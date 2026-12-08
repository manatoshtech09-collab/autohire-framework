import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { GoogleGenAI, Type } from "@google/genai";
import { Briefcase, Search, Sparkles, Building2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "../contexts/AuthContext";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { collection, addDoc, serverTimestamp } from "firebase/firestore";
import { toast } from "sonner";

interface JobInfo {
  company: string;
  role: string;
  description: string;
  link: string;
}

function getSourceFromLink(link: string): string {
  if (!link || link === 'N/A') return 'Unknown';
  try {
    const url = new URL(link);
    const host = url.hostname.toLowerCase();
    if (host.includes('linkedin.com')) return 'LinkedIn';
    if (host.includes('indeed.com')) return 'Indeed';
    if (host.includes('glassdoor.com')) return 'Glassdoor';
    if (host.includes('greenhouse.io')) return 'Greenhouse';
    if (host.includes('lever.co')) return 'Lever';
    if (host.includes('workday.com')) return 'Workday';
    return host.replace(/^www\./, '');
  } catch {
    return 'Unknown';
  }
}

export default function JobSearch() {
  const { user } = useAuth();
  const [query, setQuery] = useState("");
  const [location, setLocation] = useState("");
  const [jobs, setJobs] = useState<JobInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedJob, setSelectedJob] = useState<JobInfo | null>(null);

  const [saving, setSaving] = useState(false);
  const [coverLetterPrompt, setCoverLetterPrompt] = useState("");
  const [generatedLetter, setGeneratedLetter] = useState("");
  const [generatingLetter, setGeneratingLetter] = useState(false);
  const [jobSource, setJobSource] = useState("");
  const [jobLink, setJobLink] = useState("");
  const [linkError, setLinkError] = useState("");

  const [magicRunning, setMagicRunning] = useState(false);
  const [magicStatus, setMagicStatus] = useState("");

  const magicSearch = async () => {
    if (!user) return;
    setMagicRunning(true);
    setMagicStatus("Initializing...");
    
    try {
      const { getDoc, doc, query: fsQuery, getDocs, collection } = await import("firebase/firestore");
      let linkedInUrl = "";
      let currentBaseResume = baseResume;

      try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (userDoc.exists()) {
          linkedInUrl = userDoc.data().linkedInUrl || "";
        }
        if (!currentBaseResume) {
          const q = fsQuery(collection(db, "users", user.uid, "resumes"));
          const snapshot = await getDocs(q);
          const defaultDoc = snapshot.docs.find(d => d.data().isDefault === true);
          const baseDoc = defaultDoc || snapshot.docs.find(d => d.data().base === true);
          if (baseDoc) {
            currentBaseResume = baseDoc.data().content;
            setBaseResume(currentBaseResume);
          }
        }
      } catch (err) {
        console.warn("Error fetching profile", err);
      }

      if (!linkedInUrl && !currentBaseResume && !query) {
         setMagicStatus("Error: Need a LinkedIn URL, Base Resume, or Role input.");
         setMagicRunning(false);
         return;
      }

      setMagicStatus("Searching for matching jobs...");
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      let searchPrompt = `Use Google Search to find recent open job listings. Return the top 5 distinct job listings you find with company, role, description, and link (if available).`;
      
      if (query) searchPrompt += `\nTarget Role: "${query}"`;
      if (location) searchPrompt += `\nTarget Location: "${location}"`;
      
      searchPrompt += `\n\nCRITICAL CONTEXT:
Filter and recommend jobs that SPECIFICALLY match the candidate's background. 
Pay close attention to the seniority level (e.g., Junior, Mid, Senior, Lead) and required years of experience mentioned in the job description, and compare them against the user's profile and base resume.
`;
      if (linkedInUrl) searchPrompt += `LinkedIn: ${linkedInUrl} (Review their profile summary to determine their experience level)\n`;
      if (currentBaseResume) searchPrompt += `Base Resume:\n${currentBaseResume.substring(0, 2000)}\n`;
      searchPrompt += `Only return roles that strongly align with their seniority, tech stack, and overall experience level observed.
      
CRITICAL INSTRUCTION: Your output MUST be ONLY a valid raw JSON array of objects, with no conversational text, no markdown blocks, and no explanation, like this: [{"company":"X","role":"Y","description":"Z","link":"W"}].
If you cannot access a URL, skip it, but STILL return a JSON array! Do not say "I am unable to..."`;

      const searchRes = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: searchPrompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });

      const rawText = searchRes.text?.replace(/```json\n/g, '')?.replace(/```/g, '') || "[]";
      let foundJobs = [];
      try {
        foundJobs = JSON.parse(rawText);
      } catch (err) {
        throw new Error("Failed to parse AI job list: " + rawText.substring(0, 50));
      }
      let savedCount = 0;

      for (const job of foundJobs) {
        setMagicStatus(`Evaluating: ${job.company} - ${job.role}...`);
        
        const evalPrompt = `Given the candidate's background, generate a Relevancy Score (0-100) for the following job:
Job Role: ${job.role}
Job Description: ${job.description}
Candidate LinkedIn: ${linkedInUrl || 'N/A'}
Candidate Base Resume: ${currentBaseResume || 'N/A'}

CRITERIA for evaluation:
1. Keyword match (skills, tech stack).
2. SENIORITY LEVEL match: Ensure the candidate's experience level matches the role's required seniority (e.g. Junior vs Senior).
3. YEARS OF EXPERIENCE match: Does the candidate meet the required years of experience?
4. SOFT SKILLS & CULTURAL FIT: Extract soft skills and cultural fit keywords from the job description (e.g., leadership, agile, fast-paced, communication). Compare these against keywords derived from the candidate's LinkedIn summary and base resume. Increase the relevancy score if there is strong alignment.

IMPORTANT: If there is a clear mismatch in seniority level or required years of experience (e.g., candidate is Junior but role requires Senior or 5+ years), heavily penalize the score (keep it below 50).

Output JSON with "score" and "reason". Mention any experience level mismatch explicitly in the reason, and concisely note how well soft skills/cultural fit aligned.`;

        const evalRes = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: evalPrompt
        });
        const rawEval = evalRes.text?.replace(/```json\n/g, '')?.replace(/```/g, '') || '{}';
        let evalData = { score: 0 };
        try {
          evalData = JSON.parse(rawEval);
        } catch (e) {
          console.warn("Failed to parse", rawEval);
        }
        
        let finalScore = evalData.score;
        if (evalData.score < 85) {
            setMagicStatus(`Checking if factual tailoring can improve score for ${job.company}...`);
            const tailoringEvalPrompt = `You evaluated the candidate's base resume for the role of ${job.role} at ${job.company} (Score: ${evalData.score}%).
Now, determine if the resume can be strategically tailored to highlight existing factual information to improve the relevance score to 85% or above, STRICTLY WITHOUT any hallucinations or making up information.

Job Description: ${job.description}
Candidate Base Resume: ${currentBaseResume || linkedInUrl || 'N/A'}

Return JSON with "canImprove" (boolean), "newScore" (number - your estimate of the score after factual tailoring), and "reason" (string - briefly explain how).

CRITICAL INSTRUCTION: Output ONLY parseable raw JSON like {"canImprove": true, "newScore": 90, "reason": "..."}.`;
            try {
                const tailoringRes = await ai.models.generateContent({ 
                    model: "gemini-2.5-flash", 
                    contents: tailoringEvalPrompt
                });
                const rawTailor = tailoringRes.text?.replace(/```json\n/g, '')?.replace(/```/g, '') || '{}';
                const tailData = JSON.parse(rawTailor);
                
                if (tailData.canImprove && tailData.newScore >= 85) {
                     finalScore = tailData.newScore;
                }
            } catch (err) {
                 console.warn("Tailoring check failed");
            }
        }
        
        if (finalScore >= 85) {
           setMagicStatus(`High Match (${finalScore}%). Tailoring for ${job.company}...`);
           
           const autoResumePrompt = `Tailor the following base resume for this specific job:
Job Role: ${job.role}
Company: ${job.company}
Job Description: ${job.description}

CRITICAL INSTRUCTIONS:
1. Identify and extract nuanced skills, tools, and technologies from the Job Description.
2. Strongly prioritize keywords that are explicitly mentioned as 'required', 'preferred', or 'nice to have'.
3. Integrate these keywords naturally into the base resume's bullet points and skills section ONLY if they align with the user's base experience. Do not fabricate experience.
4. Reword bullet points to highlight outcomes that match the job's core responsibilities.

BASE RESUME:
${currentBaseResume}

Your task is to:
1. Identify and extract nuanced skills and technologies from the Job Description. Prioritize keywords that are explicitly mentioned as 'required' or 'preferred'.
2. Highlight which of those keywords match the user's base resume or LinkedIn skills, indicating if they meet a required or preferred skill.
3. Generate multiple resume variations for A/B testing (e.g., Variation A: Standard, Variation B: Impact/Metric-driven).

Output your response EXACTLY in the following plain-text format:

========================================
EXTRACTED KEYWORDS (Required & Preferred)
========================================
Required:
- [Keyword 1]

Preferred:
- [Keyword 2]

========================================
MATCHING SKILLS HIGHLIGHTED
========================================
- [Matching Skill 1] (Meets Required/Preferred) (found in [Source])
- [Matching Skill 2] (Meets Required/Preferred) (found in [Source])

========================================
RESUME VARIATION A (Standard)
========================================
[Full tailored resume plain text...]

========================================
RESUME VARIATION B (Impact-driven)
========================================
[Full tailored resume plain text...]`;

           const [letterRes, resumeRes] = await Promise.all([
               ai.models.generateContent({ model: "gemini-2.5-flash", contents: `Write a tailored cover letter for:\nJob: ${job.role} at ${job.company}\nDesc: ${job.description}\nResume:\n${currentBaseResume}\nOutput only letter.` }),
               currentBaseResume ? ai.models.generateContent({ model: "gemini-2.5-flash", contents: autoResumePrompt }) : Promise.resolve(null)
           ]);

           let newlyGeneratedResumeId = "";
           if (resumeRes?.text) {
               const resumeRef = await addDoc(collection(db, "users", user.uid, "resumes"), {
                   name: `${job.role} - ${job.company} (Auto)`,
                   content: resumeRes.text,
                   base: false,
                   createdAt: serverTimestamp(),
                   updatedAt: serverTimestamp()
               });
               newlyGeneratedResumeId = resumeRef.id;
           }

           const newAppRef = await addDoc(collection(db, "users", user.uid, "applications"), {
               company: job.company,
               role: job.role,
               jobDescription: job.description,
               status: "Saved",
               source: getSourceFromLink(job.link),
               relevancyScore: finalScore,
               isAutomated: true,
               resumeId: newlyGeneratedResumeId,
               coverLetter: letterRes.text || "",
               createdAt: serverTimestamp(),
               updatedAt: serverTimestamp()
           });
           
           await addDoc(collection(db, "users", user.uid, "applications", newAppRef.id, "history"), {
             status: "Saved",
             note: `Automatically discovered (Match: ${finalScore}%). Tailored resume/cover letter generated.`,
             createdAt: serverTimestamp()
           });

           savedCount++;
        }
      }

      setMagicStatus(`Done! Auto-saved ${savedCount} high-match applications.`);
    } catch (e) {
      console.error(e);
      setMagicStatus("Error occurred during magic run.");
    } finally {
      setTimeout(() => setMagicRunning(false), 3000);
    }
  };

  const searchJobs = async () => {
    if (!query || !user) return;
    setLoading(true);
    setJobs([]);
    
    try {
      // 1. Fetch user profile (LinkedIn URL) and base resume
      const { getDoc, doc, query: fsQuery, getDocs, collection } = await import("firebase/firestore");
      let linkedInUrl = "";
      let currentBaseResume = baseResume;

      try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (userDoc.exists()) {
          linkedInUrl = userDoc.data().linkedInUrl || "";
        }
        if (!currentBaseResume) {
          const q = fsQuery(collection(db, "users", user.uid, "resumes"));
          const snapshot = await getDocs(q);
          const defaultDoc = snapshot.docs.find(d => d.data().isDefault === true);
          const baseDoc = defaultDoc || snapshot.docs.find(d => d.data().base === true);
          if (baseDoc) {
            currentBaseResume = baseDoc.data().content;
            setBaseResume(currentBaseResume);
          }
        }
      } catch (err) {
        console.warn("Could not fetch user profile details for search augmentation.", err);
      }

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      let prompt = `Use Google Search to find recent open job listings for "${query}" in "${location}". Return the top 5 distinct job listings you find with the company name, role title, a summary description, and an application link (if available, otherwise put "N/A").`;
      
      if (linkedInUrl || currentBaseResume) {
        prompt += `\n\nCRITICAL CONTEXT:
Filter and recommend jobs that SPECIFICALLY match the candidate's background. 
Pay close attention to the seniority level (e.g., Junior, Mid, Senior, Lead) and required years of experience mentioned in the job description, and compare them against the user's profile and base resume.
`;
        if (linkedInUrl) {
          prompt += `The candidate's LinkedIn profile is: ${linkedInUrl}. Please use Google Search to quickly review their public profile summary to determine their experience level if possible.\n`;
        }
        if (currentBaseResume) {
          prompt += `Here is their base resume summary for matching intent:\n${currentBaseResume.substring(0, 2000)}\n`;
        }
        prompt += `Only return roles that strongly align with their seniority, tech stack, and overall experience level observed.
        
CRITICAL INSTRUCTION: Your output MUST be ONLY a valid raw JSON array of objects, with no conversational text, no markdown blocks, and no explanation, like this: [{"company":"X","role":"Y","description":"Z","link":"W"}].
If you cannot access a URL, skip it, but STILL return a JSON array! Do not say "I am unable to..."`;
      } else {
        prompt += `\n\nCRITICAL INSTRUCTION: Your output MUST be ONLY a valid raw JSON array of objects, with no conversational text, no markdown blocks, and no explanation, like this: [{"company":"X","role":"Y","description":"Z","link":"W"}].`;
      }

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash", // Switched to pro-preview to support complex reasoning & search
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });
      
      const rawText = response.text?.replace(/```json\n/g, '')?.replace(/```/g, '') || "[]";
      let jobsLocal = [];
      try {
        jobsLocal = JSON.parse(rawText);
      } catch (e) {
        throw new Error("Failed to parse Gemini output: " + rawText.substring(0, 50));
      }
      setJobs(jobsLocal);
    } catch (e: any) {
      console.error(e);
      toast.error("Failed to search jobs: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const [baseResume, setBaseResume] = useState<string | null>(null);
  const [generatedResume, setGeneratedResume] = useState("");

  const tailorApplication = async () => {
    if (!selectedJob || !user) return;
    setGeneratingLetter(true);
    try {
      // 1. Fetch base resume first
      let currentBaseResume = baseResume;
      if (!currentBaseResume) {
        const { query, getDocs, collection } = await import("firebase/firestore");
        const qInfo = query(collection(db, "users", user.uid, "resumes"));
        const snapshot = await getDocs(qInfo);
        const defaultDoc = snapshot.docs.find(d => d.data().isDefault === true);
        const baseDoc = defaultDoc || snapshot.docs.find(d => d.data().base === true);
        if (baseDoc) {
          currentBaseResume = baseDoc.data().content;
          setBaseResume(currentBaseResume);
        }
      }

      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      
      // 2. Generate Cover Letter
      const letterPrompt = `You are an expert career coach. Write a tailored, professional cover letter for the following job:
Job Role: ${selectedJob.role}
Company: ${selectedJob.company}
Job Description summary: ${selectedJob.description}
User's Notes: ${coverLetterPrompt || "None"}
${currentBaseResume ? `Base Resume for Context:\n${currentBaseResume}` : ""}
Return ONLY the cover letter text.`;

      // 3. Generate Tailored Resume (if base exists)
      const resumePrompt = `You are an expert resume writer. Tailor the following base resume for this specific job:
Job Role: ${selectedJob.role}
Company: ${selectedJob.company}
Job Description: ${selectedJob.description}

CRITICAL INSTRUCTIONS:
1. Identify and extract nuanced skills, tools, and technologies from the Job Description.
2. Strongly prioritize keywords that are explicitly mentioned as 'required', 'preferred', or 'nice to have'.
3. Integrate these keywords naturally into the user's bullet points and skills section ONLY if they align with the user's base experience. Do not fabricate experience.
4. Reword bullet points to highlight outcomes that match the job's core responsibilities.

BASE RESUME:
${currentBaseResume}

Your task is to:
1. Identify and extract nuanced skills and technologies from the Job Description. Prioritize keywords that are explicitly mentioned as 'required' or 'preferred'.
2. Highlight which of those keywords match the user's base resume or LinkedIn skills, indicating if they meet a required or preferred skill.
3. Generate multiple resume variations for A/B testing (e.g., Variation A: Standard/Conservative, Variation B: Impact/Metric-driven).

Output your response EXACTLY in the following plain-text format (no markdown code blocks, just text):

========================================
EXTRACTED KEYWORDS (Required & Preferred)
========================================
Required:
- [Keyword 1]

Preferred:
- [Keyword 2]

========================================
MATCHING SKILLS HIGHLIGHTED
========================================
- [Matching Skill 1] (Meets Required/Preferred) (found in [Source])
- [Matching Skill 2] (Meets Required/Preferred) (found in [Source])

========================================
RESUME VARIATION A (Standard/Conservative)
========================================
[Full tailored resume plain text...]

========================================
RESUME VARIATION B (Impact/Metric-driven)
========================================
[Full tailored resume plain text...]`;

      const [letterRes, resumeRes] = await Promise.all([
        ai.models.generateContent({ model: "gemini-2.5-flash", contents: letterPrompt }),
        currentBaseResume ? ai.models.generateContent({ model: "gemini-2.5-flash", contents: resumePrompt }) : Promise.resolve(null)
      ]);

      setGeneratedLetter(letterRes.text || "");
      if (resumeRes) setGeneratedResume(resumeRes.text || "");

    } catch (e: any) {
      console.error(e);
      toast.error("Failed to tailor: " + e.message);
    } finally {
      setGeneratingLetter(false);
    }
  };

  const saveApplication = async () => {
    if (!user || !selectedJob) return;
    setSaving(true);
    try {
      // Create Resume doc first if generated
      let resumeId = "";
      if (generatedResume) {
        const resumeRef = await addDoc(collection(db, "users", user.uid, "resumes"), {
          name: `${selectedJob.role} - ${selectedJob.company}`,
          content: generatedResume,
          base: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        resumeId = resumeRef.id;
      }

      // Create App
      const appPayload: any = {
        company: selectedJob.company,
        role: selectedJob.role,
        jobDescription: selectedJob.description,
        status: "Saved",
        source: jobSource || "Unknown",
        jobUrl: jobLink || "N/A",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      
      if (resumeId) {
        appPayload.resumeId = resumeId;
      }
      
      if (generatedLetter) {
        appPayload.coverLetter = generatedLetter;
      }

      await addDoc(collection(db, "users", user.uid, "applications"), appPayload);
      setSelectedJob(null);
      setGeneratedLetter("");
      setGeneratedResume("");
      toast.success("Application successfully saved to your tracker!");
    } catch (error: any) {
      handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}/applications`);
      toast.error("Failed to save application: " + error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Find Jobs</h2>
        <p className="text-zinc-500">Let AI search the web for open positions tailored to you.</p>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col md:flex-row gap-4">
            <div className="flex-1 space-y-2">
              <Label>Role or Keywords</Label>
              <Input placeholder="e.g. Frontend Developer React" value={query} onChange={e => setQuery(e.target.value)} />
            </div>
            <div className="flex-1 space-y-2">
              <Label>Location</Label>
              <Input placeholder="Remote or City" value={location} onChange={e => setLocation(e.target.value)} />
            </div>
            <div className="flex items-end gap-2 shrink-0">
              <Button onClick={searchJobs} disabled={loading || magicRunning || !query} className="flex-1 md:w-auto">
                {loading ? "Searching..." : <><Search className="w-4 h-4 mr-2" /> Search Web</>}
              </Button>
              <Button onClick={magicSearch} disabled={loading || magicRunning} variant="secondary" className="flex-1 md:w-auto text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border-indigo-200 border">
                {magicRunning ? <Sparkles className="w-4 h-4 mr-2 animate-pulse" /> : <Sparkles className="w-4 h-4 mr-2" />}
                Auto-Discover & Save
              </Button>
            </div>
          </div>
          {magicRunning && (
            <div className="mt-4 p-3 bg-indigo-50 text-indigo-800 rounded-md text-sm flex items-center gap-3">
              <div className="w-4 h-4 rounded-full border-2 border-indigo-500 border-t-transparent animate-spin shrink-0" />
              <span className="font-mono text-xs">{magicStatus}</span>
            </div>
          )}
          {(magicStatus && !magicRunning) && (
            <div className="mt-4 p-3 bg-zinc-50 border rounded-md text-sm font-mono text-xs text-zinc-600">
              {magicStatus}
            </div>
          )}
        </CardContent>
      </Card>

      {jobs.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {jobs.map((job, idx) => (
            <Card key={idx}>
              <CardHeader>
                <CardTitle className="text-lg flex items-center gap-2">
                  <Building2 className="w-4 h-4" /> {job.company}
                </CardTitle>
                <CardDescription className="text-black font-medium">{job.role}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-zinc-600 line-clamp-3">{job.description}</p>
                {job.link !== "N/A" && (
                  <a href={job.link} target="_blank" rel="noreferrer" className="text-xs text-blue-600 hover:underline mt-2 inline-block">
                    {job.link}
                  </a>
                )}
              </CardContent>
              <CardFooter>
                <Button variant="outline" className="w-full" onClick={() => {
                  setSelectedJob(job);
                  setGeneratedLetter("");
                  setGeneratedResume("");
                  setCoverLetterPrompt("");
                  setJobSource(getSourceFromLink(job.link));
                  setJobLink(job.link === "N/A" ? "" : job.link);
                  setLinkError("");
                }}>
                  Tailor & Save Application
                </Button>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      {/* Tailor Dialog */}
      <Dialog open={!!selectedJob} onOpenChange={(open) => !open && setSelectedJob(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Tailor Application</DialogTitle>
            <DialogDescription>
              Generate a custom cover letter and save this job to your applications tracker.
            </DialogDescription>
          </DialogHeader>
          
          {selectedJob && (
            <div className="space-y-4 py-4">
              <div className="bg-zinc-50 p-4 rounded-md text-sm border flex flex-col gap-2">
                <span className="font-semibold">{selectedJob.company} - {selectedJob.role}</span>
                <div className="flex flex-col gap-1 mt-2">
                  <div className="flex items-center gap-2">
                    <Label className="w-16">Link:</Label>
                    <Input 
                      value={jobLink} 
                      onChange={e => {
                        const val = e.target.value;
                        setJobLink(val);
                        if (val && !/^https?:\/\/.+\..+/.test(val)) {
                          setLinkError("Please enter a valid URL (e.g. https://example.com)");
                        } else {
                          setLinkError("");
                        }
                      }} 
                      placeholder="e.g. https://linkedin.com/jobs/..." 
                      className={`h-8 ${linkError ? "border-red-500 focus-visible:ring-red-500" : ""}`}
                    />
                  </div>
                  {linkError && <span className="text-xs text-red-500 ml-16">{linkError}</span>}
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <Label className="w-16">Source:</Label>
                  <Input 
                    value={jobSource} 
                    onChange={e => setJobSource(e.target.value)} 
                    placeholder="e.g. LinkedIn, Indeed..." 
                    className="h-8"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label>Notes for AI (Optional)</Label>
                <Textarea 
                  placeholder="E.g., Highlight my 5 years in React and my recent project leading a team."
                  value={coverLetterPrompt}
                  onChange={e => setCoverLetterPrompt(e.target.value)}
                />
              </div>

              <Button onClick={tailorApplication} variant="secondary" className="w-full" disabled={generatingLetter}>
                <Sparkles className="w-4 h-4 mr-2" />
                {generatingLetter ? "Tailoring & Generating..." : "Autogenerate Resume & Cover Letter"}
              </Button>

              {generatedLetter && (
                <div className="space-y-4 border-t pt-4">
                  <div className="space-y-2">
                    <Label>Tailored Cover Letter</Label>
                    <Textarea 
                      className="min-h-[200px] font-serif text-sm"
                      value={generatedLetter}
                      onChange={e => setGeneratedLetter(e.target.value)}
                    />
                  </div>
                  {generatedResume && (
                    <div className="space-y-2">
                      <Label>Tailored Resume</Label>
                      <Textarea 
                        className="min-h-[200px] font-mono text-sm"
                        value={generatedResume}
                        onChange={e => setGeneratedResume(e.target.value)}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedJob(null)}>Cancel</Button>
            <Button onClick={saveApplication} disabled={saving || !!linkError}>{saving ? "Saving..." : "Save Application"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

    </div>
  );
}
