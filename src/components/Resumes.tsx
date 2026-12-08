import { useState, useEffect, useRef } from "react";
import { useAuth } from "../contexts/AuthContext";
import { collection, doc, query, getDocs, updateDoc, setDoc, getDoc, onSnapshot, deleteDoc } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Trash2, Star, Eye, Edit2, Play, Upload } from "lucide-react";
import mammoth from "mammoth";
import { GoogleGenAI } from "@google/genai";
import { toast } from "sonner";

export default function Resumes() {
  const { user } = useAuth();
  const [baseResume, setBaseResume] = useState("");
  const [linkedInUrl, setLinkedInUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [resumes, setResumes] = useState<any[]>([]);
  const [viewResume, setViewResume] = useState<any | null>(null);

  useEffect(() => {
    if (!user) return;
    const fetchProfile = async () => {
      try {
        const userDoc = await getDoc(doc(db, "users", user.uid));
        if (userDoc.exists() && userDoc.data().linkedInUrl) {
          setLinkedInUrl(userDoc.data().linkedInUrl);
        }
      } catch (e) {
        console.error("Error fetching profile", e);
      }
    };
    fetchProfile();

    const q = query(collection(db, "users", user.uid, "resumes"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const data = snapshot.docs.map(d => ({ id: d.id, ...(d.data() as any) }));
      const base = data.find(r => r.base === true);
      if (base) setBaseResume(base.content);
      
      setResumes(data.filter(r => !r.base).sort((a, b) => (b.createdAt?.toMillis ? b.createdAt.toMillis() : b.createdAt) - (a.createdAt?.toMillis ? a.createdAt.toMillis() : a.createdAt)));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/resumes`);
    });

    return () => unsubscribe();
  }, [user]);

  const saveProfile = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, "users", user.uid), {
        linkedInUrl: linkedInUrl
      });

      const q = query(collection(db, "users", user.uid, "resumes"));
      const snapshot = await getDocs(q);
      const base = snapshot.docs.find(d => d.data().base === true);
      
      const payload = {
        name: "Base Resume",
        content: baseResume,
        base: true,
        updatedAt: new Date().getTime(),
        createdAt: base && base.data().createdAt ? base.data().createdAt : new Date().getTime()
      };

      if (base) {
        await updateDoc(doc(db, "users", user.uid, "resumes", base.id), payload);
      } else {
        await setDoc(doc(collection(db, "users", user.uid, "resumes")), payload);
      }
      toast.success("Profile and base resume saved!");
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, `users/${user.uid}/resumes`);
      toast.error("Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const deleteResume = async (id: string) => {
    if (!user || !confirm("Are you sure you want to delete this resume?")) return;
    try {
      await deleteDoc(doc(db, "users", user.uid, "resumes", id));
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `users/${user.uid}/resumes/${id}`);
    }
  };

  const setDefaultResume = async (id: string) => {
    if (!user) return;
    try {
      // Unset previous defaults
      const currentDefault = resumes.find(r => r.isDefault);
      if (currentDefault) {
        await updateDoc(doc(db, "users", user.uid, "resumes", currentDefault.id), { isDefault: false });
      }
      await updateDoc(doc(db, "users", user.uid, "resumes", id), { isDefault: true });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${user.uid}/resumes/${id}`);
    }
  };

  const renameResume = async (id: string, currentName: string) => {
    const newName = prompt("Enter new name for the resume:", currentName);
    if (!newName || newName === currentName || !user) return;
    try {
      await updateDoc(doc(db, "users", user.uid, "resumes", id), { name: newName });
    } catch (e) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${user.uid}/resumes/${id}`);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith(".txt")) {
      const text = await file.text();
      setBaseResume(text);
      return;
    }

    if (file.name.endsWith(".docx")) {
      setExtracting(true);
      try {
        const arrayBuffer = await file.arrayBuffer();
        const result = await mammoth.extractRawText({ arrayBuffer });
        setBaseResume(result.value);
      } catch (err: any) {
        console.error("Extraction error:", err);
        toast.error("Failed to extract text from DOCX.");
      } finally {
        setExtracting(false);
      }
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    if (file.name.endsWith(".pdf") || file.type === "application/pdf") {
      setExtracting(true);
      try {
        const arrayBuffer = await file.arrayBuffer();
        const pdfjsLib = await import('pdfjs-dist');
        
        pdfjsLib.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${pdfjsLib.version}/build/pdf.worker.min.mjs`;
        
        const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
        let fullText = '';
        
        for (let i = 1; i <= pdf.numPages; i++) {
          const page = await pdf.getPage(i);
          const textContent = await page.getTextContent();
          const pageText = textContent.items.map((item: any) => item.str).join(' ');
          fullText += pageText + '\n';
        }
        
        setBaseResume(fullText);
      } catch(err: any) {
        console.error("PDF Extraction error:", err);
        toast.error("Failed to parse PDF: " + err.message);
      } finally {
        setExtracting(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
      return;
    } else {
      toast.error("Please upload a PDF, DOCX, or TXT file.");
    }
  };

  return (
    <div className="space-y-6 pt-8 px-8 pb-4">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Resumes & Profile</h2>
        <p className="text-zinc-500">Manage your LinkedIn profile and base resume which AI uses to tailor job applications.</p>
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Profile Setup</CardTitle>
            <CardDescription>Provide your LinkedIn URL and attach or paste your full resume text.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>LinkedIn Profile URL</Label>
              <Input 
                placeholder="https://www.linkedin.com/in/yourprofile" 
                value={linkedInUrl}
                onChange={e => setLinkedInUrl(e.target.value)}
              />
            </div>
            <div className="space-y-2 pt-2">
              <div className="flex items-center justify-between">
                <Label>Base Resume Text</Label>
                <div className="flex items-center gap-2">
                   <Input 
                     type="file" 
                     className="hidden" 
                     ref={fileInputRef} 
                     accept=".pdf,.docx,.txt"
                     onChange={handleFileUpload}
                   />
                   <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={extracting}>
                     <Upload className="w-4 h-4 mr-2" />
                     {extracting ? "Extracting..." : "Upload Resume (PDF/DOCX)"}
                   </Button>
                </div>
              </div>
              <Textarea 
                placeholder="Experience: Software Engineer at Google..."
                className="min-h-[300px] font-mono text-sm leading-relaxed"
                value={baseResume}
                onChange={e => setBaseResume(e.target.value)}
              />
            </div>
            <Button onClick={saveProfile} disabled={saving}>
              {saving ? "Saving..." : "Save Profile & Resume"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tailored Resumes</CardTitle>
            <CardDescription>Generated variations from your applications.</CardDescription>
          </CardHeader>
          <CardContent>
             {resumes.length === 0 ? (
                <div className="text-zinc-500 text-sm text-center italic py-8">No tailored resumes generated yet. Applications you create will place them here.</div>
             ) : (
                <div className="space-y-3 max-h-[500px] overflow-y-auto pr-2">
                  {resumes.map(r => (
                    <div key={r.id} className="p-4 rounded-lg border bg-zinc-50/50 flex flex-col gap-3">
                      <div className="flex items-start justify-between">
                         <div className="space-y-1">
                           <div className="font-semibold flex items-center gap-2 text-sm">
                             {r.name}
                             {r.isDefault && <span className="bg-yellow-100 text-yellow-800 text-[10px] px-2 py-0.5 rounded-full font-bold uppercase">Default</span>}
                           </div>
                           <div className="text-xs text-zinc-500">
                             {r.createdAt?.toDate ? r.createdAt.toDate().toLocaleDateString() : new Date(r.createdAt).toLocaleDateString()}
                           </div>
                         </div>
                         <div className="flex gap-1">
                           <Button variant="ghost" size="icon" onClick={() => setViewResume(r)} title="View Resume">
                             <Eye className="w-4 h-4 text-zinc-500" />
                           </Button>
                           <Button variant="ghost" size="icon" onClick={() => renameResume(r.id, r.name)} title="Rename">
                             <Edit2 className="w-4 h-4 text-zinc-500" />
                           </Button>
                           <Button variant="ghost" size="icon" onClick={() => setDefaultResume(r.id)} title="Set as Default">
                             <Star className={`w-4 h-4 ${r.isDefault ? "text-yellow-500 fill-yellow-500" : "text-zinc-400"}`} />
                           </Button>
                           <Button variant="ghost" size="icon" onClick={() => deleteResume(r.id)} title="Delete" className="text-red-500 hover:text-red-600 hover:bg-red-50">
                             <Trash2 className="w-4 h-4" />
                           </Button>
                         </div>
                      </div>
                    </div>
                  ))}
                </div>
             )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={!!viewResume} onOpenChange={(open) => !open && setViewResume(null)}>
        <DialogContent className="max-w-3xl h-[80vh] flex flex-col p-6">
          <DialogHeader>
            <DialogTitle>{viewResume?.name}</DialogTitle>
          </DialogHeader>
          <Textarea 
             className="flex-1 font-mono text-xs p-4 resize-none" 
             value={viewResume?.content || ""} 
             readOnly
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
