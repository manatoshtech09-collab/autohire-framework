import { useState, useEffect, useRef } from "react";
import { useAuth } from "../contexts/AuthContext";
import { collection, doc, query, getDocs, updateDoc, getDoc, addDoc, serverTimestamp } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GoogleGenAI, Type } from "@google/genai";
import { Bot, Play, Square, Settings, Trash2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface LogEntry {
  id: string;
  timestamp: Date;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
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

export default function AutomationAgent() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<any>(null);
  const [baseResume, setBaseResume] = useState<string>("");
  const [loading, setLoading] = useState(true);
  
  const [automationEnabled, setAutomationEnabled] = useState(false);
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(true);
  const [emailAlertFrequency, setEmailAlertFrequency] = useState<'immediate' | 'daily'>('daily');
  const [saving, setSaving] = useState(false);
  const [polling, setPolling] = useState(false);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [logFilter, setLogFilter] = useState<'all' | 'info' | 'success' | 'warning' | 'error'>('all');
  const logsEndRef = useRef<HTMLDivElement>(null);

  const agentInterval = useRef<NodeJS.Timeout | null>(null);

  const addLog = (message: string, type: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    setLogs(prev => [...prev, { id: Math.random().toString(), timestamp: new Date(), message, type }]);
  };

  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  useEffect(() => {
    if (!user) return;
    const fetchSettings = async () => {
      try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (userDoc.exists()) {
          const data = userDoc.data();
          setProfile(data);
          setAutomationEnabled(data.automationEnabled || false);
          setEmailAlertsEnabled(data.emailAlertsEnabled !== undefined ? data.emailAlertsEnabled : true);
          setEmailAlertFrequency(data.emailAlertFrequency || 'daily');
        }

        const q = query(collection(db, "users", user.uid, "resumes"));
        const snapshot = await getDocs(q);
        const defaultDoc = snapshot.docs.find(d => d.data().isDefault === true);
        const base = defaultDoc || snapshot.docs.find(d => d.data().base === true);
        if (base) {
          setBaseResume(base.data().content);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [user]);

  const saveSettings = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, "users", user.uid), {
        automationEnabled,
        emailAlertsEnabled,
        emailAlertFrequency
      });
      addLog("Settings saved successfully.", "success");
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${user.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const toggleAgent = async () => {
    const newState = !automationEnabled;
    setAutomationEnabled(newState);
    
    if (user) {
      try {
        await updateDoc(doc(db, "users", user.uid), { automationEnabled: newState });
        addLog(newState ? "Agent started. Monitoring for jobs..." : "Agent stopped.", newState ? "success" : "info");
      } catch (e) {
        addLog("Failed to update agent state.", "error");
      }
    }
  };

  const runAgentCycle = async () => {
    if (!user || polling) return;
    setPolling(true);
    addLog(`Starting search cycle based on your profile & resume...`);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      // 1. Search for Jobs
      let prompt = `Use Google Search to find recent open job listings in Hyderabad (WFO & Hybrid) OR Global (Remote). Return the top 5 distinct job listings you find with the company name, role title, a summary description, and an application link (if available, otherwise put "N/A").`;
      
      if (profile?.linkedInUrl || baseResume) {
        prompt += `\n\nCRITICAL CONTEXT:
Filter and recommend jobs that SPECIFICALLY match the candidate's background. 
You MUST base your search ENTIRELY on the candidate's LinkedIn profile and Base Resume below. For location, STRICTLY limit the jobs to either "Hyderabad (WFO or Hybrid)" or "Global (Remote)".
Pay close attention to the seniority level (e.g., Junior, Mid, Senior, Lead) and required years of experience mentioned in the job description, and compare them against the user's profile and base resume.
`;
        if (profile?.linkedInUrl) {
          prompt += `The candidate's LinkedIn profile is: ${profile.linkedInUrl}. Use Google Search to evaluate their public profile summary to determine their experience level.\n`;
        }
        if (baseResume) {
          prompt += `Base resume:\n${baseResume.substring(0, 2000)}\n`;
        }
        prompt += `Only return roles that strongly align with their seniority, tech stack, and overall experience level observed.
        
CRITICAL INSTRUCTION: Your output MUST be ONLY a valid raw JSON array of objects, with no conversational text, no markdown blocks, and no explanation, like this: [{"company":"X","role":"Y","description":"Z","link":"W"}].
If you cannot access a URL, skip it, but STILL return a JSON array! Do not say "I am unable to..."`;
      }

      addLog("Querying search engines via Gemini...");
      const searchRes = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });

      const rawText = searchRes.text?.replace(/```json\n/g, '')?.replace(/```/g, '') || "[]";
      let jobs = [];
      try {
        jobs = JSON.parse(rawText);
      } catch (err) {
        throw new Error("Failed to parse Gemini job list output: " + rawText.substring(0, 50));
      }
      addLog(`Found ${jobs.length} potential listings.`);

      for (const job of jobs) {
        addLog(`Evaluating: ${job.role} at ${job.company}...`);
        
        // 2. Compute Relevancy Score & Decide
        const evaluatePrompt = `Given the candidate's background, generate a Relevancy Score (0-100) for the following job:
Job Role: ${job.role}
Job Description: ${job.description}

Candidate LinkedIn: ${profile?.linkedInUrl || 'N/A'}
Candidate Base Resume: ${baseResume || 'N/A'}

CRITERIA for evaluation:
1. Keyword match (skills, tech stack).
2. SENIORITY LEVEL match: Ensure the candidate's experience level matches the role's required seniority (e.g. Junior vs Senior).
3. YEARS OF EXPERIENCE match: Does the candidate meet the required years of experience?
4. SOFT SKILLS & CULTURAL FIT: Extract soft skills and cultural fit keywords from the job description (e.g., leadership, agile, fast-paced, communication). Compare these against keywords derived from the candidate's LinkedIn summary and base resume. Increase the relevancy score if there is strong alignment.

IMPORTANT: If there is a clear mismatch in seniority level or required years of experience (e.g., candidate is Junior but role requires Senior or 5+ years), heavily penalize the score (keep it below 50).

Output JSON with a "score" (number) and a "reason" (short string). Mention any experience level mismatch explicitly in the reason, and concisely note how well soft skills/cultural fit aligned.`;

        const evalRes = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: evaluatePrompt
        });

        const rawEval = evalRes.text?.replace(/```json\n/g, '')?.replace(/```/g, '') || '{}';
        let evalData = { score: 0, reason: "Failed to parse API output" };
        try {
          evalData = JSON.parse(rawEval);
        } catch(e) {
          console.warn("Failed to parse eval JSON:", rawEval);
        }
        addLog(`Score: ${evalData.score}% - ${evalData.reason}`, evalData.score >= 85 ? "success" : "warning");

        let finalScore = evalData.score;
        if (evalData.score < 85) {
            addLog(`Checking if factual tailoring can improve score above 85% for ${job.company}...`);
            const tailoringEvalPrompt = `You evaluated the candidate's base resume for the role of ${job.role} at ${job.company} (Score: ${evalData.score}%).
Now, determine if the resume can be strategically tailored to highlight existing factual information to improve the relevance score to 85% or above, STRICTLY WITHOUT any hallucinations or making up information.

Job Description: ${job.description}
Candidate Base Resume: ${baseResume || profile?.linkedInUrl || 'N/A'}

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
                     addLog(`Tailoring can improve score to ${finalScore}%. Proceeding with tailored application...`, 'success');
                } else {
                     addLog(`Skipped ${job.company} (Score cannot be improved factually to 85%. Reason: ${tailData.reason || 'N/A'}).`);
                }
            } catch (err) {
                 addLog(`Skipped ${job.company} (Failed to evaluate tailoring potential).`);
            }
        }

        if (finalScore >= 85) {
            addLog(`Generating tailored application materials for ${job.company} (Score: ${finalScore}%)...`, "success");
            
            // 3. Generate Tailored Resume & Cover Letter
            const letterPrompt = `Write a tailored, professional cover letter for the following job:
Job Role: ${job.role}
Company: ${job.company}
Job Description summary: ${job.description}
Candidate LinkedIn: ${profile?.linkedInUrl || "Not provided"}
${baseResume ? `Base Resume for Context:\n${baseResume}` : ""}
Return ONLY the cover letter text.`;

            const resumePrompt = `Tailor the following base resume for this specific job:
Job Role: ${job.role}
Company: ${job.company}
Job Description: ${job.description}

CRITICAL INSTRUCTIONS:
1. Identify and extract nuanced skills, tools, and technologies from the Job Description.
2. Strongly prioritize keywords that are explicitly mentioned as 'required', 'preferred', or 'nice to have'.
3. Integrate these keywords naturally into the base resume's bullet points and skills section ONLY if they align with the user's base experience. Do not fabricate experience.
4. Reword bullet points to highlight outcomes that match the job's core responsibilities.

BASE RESUME:
${baseResume}

Your task is to:
1. Identify and extract nuanced skills and technologies from the Job Description. Prioritize keywords that are explicitly mentioned as 'required' or 'preferred'.
2. Highlight which of those keywords match the user's base resume or LinkedIn profile, indicating if they meet a required or preferred skill.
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

            const [letterOut, resumeOut] = await Promise.all([
                ai.models.generateContent({ model: "gemini-2.5-flash", contents: letterPrompt }),
                baseResume ? ai.models.generateContent({ model: "gemini-2.5-flash", contents: resumePrompt }) : Promise.resolve(null)
            ]);

            const generatedLetter = letterOut.text || "";
            const generatedResume = resumeOut?.text || "";

            // 4. Save to Firestore
            addLog(`Saving application for ${job.company} to database...`);
            let resumeId = "";
            if (generatedResume) {
                const resumeRef = await addDoc(collection(db, "users", user.uid, "resumes"), {
                    name: `${job.role} - ${job.company} (Automated)`,
                    content: generatedResume,
                    base: false,
                    createdAt: serverTimestamp(),
                    updatedAt: serverTimestamp()
                });
                resumeId = resumeRef.id;
            }

            await addDoc(collection(db, "users", user.uid, "applications"), {
                company: job.company,
                role: job.role,
                jobDescription: job.description,
                status: "Saved",
                source: getSourceFromLink(job.link),
                jobUrl: job.link || "N/A",
                relevancyScore: finalScore,
                isAutomated: true,
                resumeId: resumeId,
                coverLetter: generatedLetter || "",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            });

            if (emailAlertsEnabled && finalScore >= 90) {
                addLog(`High match score (>=90%) for ${job.company}. Creating ${emailAlertFrequency} email alert...`, 'success');
                try {
                    await addDoc(collection(db, "mail"), {
                        to: user?.email,
                        message: {
                            subject: `High Relevancy Job Alert: ${job.role} at ${job.company}`,
                            html: `
                                <h2>New Highly Relevant Job Found!</h2>
                                <p>We found a job posting with a match score of <strong>${finalScore}%</strong>.</p>
                                <ul>
                                    <li><strong>Job Title:</strong> ${job.role}</li>
                                    <li><strong>Company:</strong> ${job.company}</li>
                                    <li><strong>Link:</strong> <a href="${job.link}">${job.link}</a></li>
                                </ul>
                                <h3>Tailored Cover Letter</h3>
                                <pre style="white-space: pre-wrap; font-family: sans-serif;">${generatedLetter || "N/A"}</pre>
                                <h3>Tailored Resume</h3>
                                <pre style="white-space: pre-wrap; font-family: sans-serif;">${generatedResume || "N/A"}</pre>
                            `
                        },
                        jobDetails: {
                            company: job.company,
                            role: job.role,
                            link: job.link,
                            score: finalScore
                        },
                        frequency: emailAlertFrequency,
                        status: emailAlertFrequency === 'immediate' ? 'sending' : 'queued_for_digest',
                        createdAt: serverTimestamp()
                    });
                } catch (err) {
                     addLog(`Failed to queue email alert: ${err instanceof Error ? err.message : String(err)}`, 'error');
                }
            }

            // 5. "Send Email" fallback
            addLog(`Application drafted for ${job.company}. Review and manually apply in the Applications tab.`, "warning");
            
        } else {
            // Already handled skipping logs in the tailor check.
        }
      }

    } catch (e: any) {
      console.error("Full agent error:", e);
      addLog(`Agent encountered an error: ${e.message}`, "error");
    } finally {
      setPolling(false);
      addLog("Cycle complete. Waiting for next interval...");
    }
  };

  useEffect(() => {
    if (automationEnabled) {
      runAgentCycle();
      agentInterval.current = setInterval(runAgentCycle, 5 * 60 * 1000);
    } else {
      if (agentInterval.current) {
        clearInterval(agentInterval.current);
      }
    }
    return () => {
      if (agentInterval.current) clearInterval(agentInterval.current);
    };
  }, [automationEnabled, profile, baseResume]);

  if (loading) return <div>Loading settings...</div>;

  return (
    <div className="space-y-6 h-full flex flex-col pt-8 pl-8 pr-8 pb-4">
      <div>
        <div className="flex items-center gap-3">
            <h2 className="text-3xl font-bold tracking-tight">24/7 Agent</h2>
            <div className={`px-2 py-1 rounded-full text-xs font-semibold ${automationEnabled ? 'bg-green-100 text-green-700' : 'bg-zinc-100 text-zinc-500'}`}>
                {automationEnabled ? 'ACTIVE' : 'INACTIVE'}
            </div>
        </div>
        <p className="text-zinc-500 mt-1">Configure your background agent to continuously search and tailor applications.</p>
        <div className="bg-blue-50 text-blue-700 p-3 rounded-md text-sm mt-4">
            <strong>Note:</strong> Since this app is running in the browser, the "24/7" agent will only run while this tab is open. For true continuous execution, the core job-polling logic would be deployed to a background worker (like Google Cloud Functions or a Cron Job).
        </div>
      </div>

      <div className="grid md:grid-cols-2 gap-6 flex-1 min-h-[400px]">
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><Settings className="w-5 h-5" /> Agent Context</CardTitle>
                    <CardDescription>The agent will automatically configure its search based purely on your LinkedIn Profile and Base Resume.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                    <div className="space-y-4 pt-4 border-t">
                        <div className="flex items-center justify-between">
                           <div>
                              <Label className="text-base">Email Alerts</Label>
                              <p className="text-xs text-zinc-500">Get notified when highly relevant jobs (&gt;90% match) are found.</p>
                           </div>
                           <label className="relative inline-flex items-center cursor-pointer">
                             <input type="checkbox" className="sr-only peer" checked={emailAlertsEnabled} onChange={e => setEmailAlertsEnabled(e.target.checked)} disabled={automationEnabled} />
                             <div className="w-11 h-6 bg-gray-200 peer-focus:outline-none ring-0 rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-blue-600"></div>
                           </label>
                        </div>
                        {emailAlertsEnabled && (
                            <div className="space-y-2">
                                <Label>Alert Frequency</Label>
                                <Select value={emailAlertFrequency} onValueChange={(val: any) => setEmailAlertFrequency(val)} disabled={automationEnabled}>
                                    <SelectTrigger className="w-[180px]">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="immediate">Immediate</SelectItem>
                                        <SelectItem value="daily">Daily Digest</SelectItem>
                                    </SelectContent>
                                </Select>
                            </div>
                        )}
                    </div>
                    <div className="pt-2 flex gap-4 border-t mt-4">
                        <Button 
                            variant="default" 
                            onClick={saveSettings} 
                            disabled={saving || automationEnabled}
                        >
                            Save Settings
                        </Button>
                        <Button
                            variant={automationEnabled ? "destructive" : "secondary"}
                            onClick={toggleAgent}
                            disabled={!profile?.linkedInUrl && !baseResume}
                            className="w-[140px]"
                        >
                            {automationEnabled ? <><Square className="w-4 h-4 mr-2" fill="currentColor" /> Stop Agent</> : <><Play className="w-4 h-4 mr-2" fill="currentColor" /> Start Agent</>}
                        </Button>
                    </div>
                    {(!profile?.linkedInUrl && !baseResume) && (
                        <p className="text-red-500 text-xs mt-2">You must add a LinkedIn URL or Base Resume in the Resumes tab first.</p>
                    )}
                </CardContent>
            </Card>
        </div>

        <Card className="flex flex-col h-[500px]">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="flex items-center gap-2"><Bot className="w-5 h-5" /> Agent Output Logs</CardTitle>
                <div className="flex items-center gap-2">
                    <Select value={logFilter} onValueChange={(value: any) => setLogFilter(value)}>
                        <SelectTrigger className="w-[120px] h-8 text-xs">
                           <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">All Logs</SelectItem>
                            <SelectItem value="info">Info</SelectItem>
                            <SelectItem value="success">Success</SelectItem>
                            <SelectItem value="warning">Warning</SelectItem>
                            <SelectItem value="error">Error</SelectItem>
                        </SelectContent>
                    </Select>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-zinc-500 hover:text-red-500 hover:bg-red-50" onClick={() => setLogs([])} title="Clear Logs">
                        <Trash2 className="w-4 h-4" />
                    </Button>
                </div>
            </CardHeader>
            <CardContent className="flex-1 bg-black text-green-400 font-mono text-xs p-4 overflow-y-auto rounded-b-xl border-t">
                {logs.filter(log => logFilter === 'all' || log.type === logFilter).length === 0 ? (
                    <div className="text-zinc-600 italic">No logs found for current filter. Start the agent to begin...</div>
                ) : (
                    <div className="space-y-1">
                        {logs.filter(log => logFilter === 'all' || log.type === logFilter).map((log) => (
                            <div key={log.id} className={`opacity-90 ${
                                log.type === 'error' ? 'text-red-400' :
                                log.type === 'success' ? 'text-green-300 font-bold' :
                                log.type === 'warning' ? 'text-yellow-400' : 'text-green-500'
                            }`}>
                                <span className="opacity-50">[{log.timestamp.toLocaleTimeString()}]</span> {log.message}
                            </div>
                        ))}
                        <div ref={logsEndRef} />
                    </div>
                )}
            </CardContent>
        </Card>
      </div>
    </div>
  );
}
