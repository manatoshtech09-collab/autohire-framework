import { useState, useEffect } from "react";
import { useAuth } from "../contexts/AuthContext";
import { collection, onSnapshot, query, orderBy, updateDoc, doc, addDoc, serverTimestamp } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Mail, Edit, Plus, Clock, Download } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import jsPDF from "jspdf";
import { toast } from "sonner";

export default function Applications() {
  const { user } = useAuth();
  const [applications, setApplications] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewApp, setViewApp] = useState<any | null>(null);
  const [viewResumeContent, setViewResumeContent] = useState("");
  
  const [history, setHistory] = useState<any[]>([]);
  const [newNote, setNewNote] = useState("");
  const [newStatus, setNewStatus] = useState("Saved");

  const [isAddingApp, setIsAddingApp] = useState(false);
  const [newAppCompany, setNewAppCompany] = useState("");
  const [newAppRole, setNewAppRole] = useState("");
  const [newAppSource, setNewAppSource] = useState("");
  const [newAppUrl, setNewAppUrl] = useState("");

  const generatePDF = (text: string, filename: string) => {
    const doc = new jsPDF();
    const margin = 10;
    const pageHeight = doc.internal.pageSize.height;
    
    // Split text to fit page width
    const lines = doc.splitTextToSize(text, doc.internal.pageSize.width - 2 * margin);
    
    let y = 10;
    lines.forEach((line: string) => {
      if (y > pageHeight - margin) {
        doc.addPage();
        y = margin;
      }
      doc.text(line, margin, y);
      y += 5; // Line height
    });
    
    doc.save(filename);
  };

  useEffect(() => {
    if (!user || !viewApp) {
      setViewResumeContent("");
      setHistory([]);
      return;
    }
    setNewStatus(viewApp.status || "Saved");
    
    // Fetch History
    const qHistory = query(
      collection(db, "users", user.uid, "applications", viewApp.id, "history"),
      orderBy("createdAt", "desc")
    );
    const unsubscribeHistory = onSnapshot(qHistory, (snapshot) => {
      setHistory(snapshot.docs.map(d => ({ id: d.id, ...d.data() })));
    }, (error) => {
      console.error(error);
    });

    if (!viewApp.resumeId) return () => unsubscribeHistory();

    const fetchResume = async () => {
      try {
        const { getDoc, doc } = await import("firebase/firestore");
        const snap = await getDoc(doc(db, "users", user.uid, "resumes", viewApp.resumeId));
        if (snap.exists()) {
          setViewResumeContent(snap.data().content || "");
        }
      } catch (e) {
        console.error("Failed to fetch tailored resume");
      }
    };
    fetchResume();

    return () => unsubscribeHistory();
  }, [user, viewApp]);

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, "users", user.uid, "applications"),
      orderBy("createdAt", "desc")
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setApplications(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
      setLoading(false);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/applications`);
    });
    return unsubscribe;
  }, [user]);

  const updateStatus = async (appId: string, newStatus: string) => {
    if (!user) return;
    try {
      await updateDoc(doc(db, "users", user.uid, "applications", appId), {
        status: newStatus,
        updatedAt: new Date().getTime()
      });
      await addDoc(collection(db, "users", user.uid, "applications", appId, "history"), {
        status: newStatus,
        note: `Status automatically updated to ${newStatus}`,
        createdAt: serverTimestamp()
      });
      toast.success(`Status updated to ${newStatus}`);
    } catch (e: any) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${user.uid}/applications/${appId}`);
      toast.error("Failed to update status: " + e.message);
    }
  };

  const addHistoryNote = async () => {
    if (!user || !viewApp || !newNote.trim()) return;
    try {
      await addDoc(collection(db, "users", user.uid, "applications", viewApp.id, "history"), {
        status: newStatus,
        note: newNote.trim(),
        createdAt: serverTimestamp()
      });
      if (newStatus !== viewApp.status) {
         await updateStatus(viewApp.id, newStatus);
         setViewApp({ ...viewApp, status: newStatus });
      }
      setNewNote("");
      toast.success("Note added!");
    } catch (e: any) {
      handleFirestoreError(e, OperationType.CREATE, `users/${user.uid}/applications/${viewApp.id}/history`);
      toast.error("Failed to add note: " + e.message);
    }
  };

  const addNewApplication = async () => {
    if (!user || !newAppCompany.trim() || !newAppRole.trim() || !newAppSource) return;
    try {
      const appRef = await addDoc(collection(db, "users", user.uid, "applications"), {
        company: newAppCompany.trim(),
        role: newAppRole.trim(),
        source: newAppSource,
        jobUrl: newAppUrl.trim(),
        status: "Saved",
        isAutomated: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      await addDoc(collection(db, "users", user.uid, "applications", appRef.id, "history"), {
        status: "Saved",
        note: `Application manually created`,
        createdAt: serverTimestamp()
      });
      setIsAddingApp(false);
      setNewAppCompany("");
      setNewAppRole("");
      setNewAppSource("");
      setNewAppUrl("");
      toast.success("Application added successfully!");
    } catch (e: any) {
      handleFirestoreError(e, OperationType.CREATE, `users/${user.uid}/applications`);
      toast.error("Failed to add application: " + e.message);
    }
  };

  if (loading) return <div>Loading...</div>;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">Applications</h2>
          <p className="text-zinc-500">Track and manage your sent applications and interviews.</p>
        </div>
        <Button onClick={() => setIsAddingApp(true)}>
          <Plus className="w-4 h-4 mr-2" /> New Application
        </Button>
      </div>

      <div className="bg-white border rounded-xl shadow-sm overflow-hidden text-sm">
        <div className="grid grid-cols-12 bg-zinc-50 border-b p-4 font-medium text-zinc-500">
          <div className="col-span-3">Company</div>
          <div className="col-span-3">Role</div>
          <div className="col-span-3">Status</div>
          <div className="col-span-3 text-right">Actions</div>
        </div>
        
        {applications.length === 0 ? (
          <div className="p-8 text-center text-zinc-500">No applications yet. Search for jobs to add some!</div>
        ) : (
          <div className="divide-y">
            {applications.map(app => (
              <div key={app.id} className="grid grid-cols-12 items-center p-4">
                <div className="col-span-3 font-medium flex flex-col items-start gap-1">
                  <div className="flex items-center gap-2">
                    {app.company}
                    {app.isAutomated && (
                      <span className="px-1.5 py-0.5 bg-indigo-100 text-indigo-700 text-[10px] rounded font-bold">AUTO</span>
                    )}
                  </div>
                  {app.source && app.source !== "Unknown" && (
                    <span className="text-[10px] text-zinc-500 font-normal uppercase tracking-wider">{app.source}</span>
                  )}
                </div>
                <div className="col-span-3 flex flex-col justify-center">
                  <span>{app.role}</span>
                  {app.relevancyScore && (
                    <span className="text-[10px] text-green-600 font-medium">{app.relevancyScore}% Match</span>
                  )}
                </div>
                <div className="col-span-3">
                  <Select value={app.status} onValueChange={(val) => updateStatus(app.id, val)}>
                    <SelectTrigger className="w-[140px] h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Saved">Saved</SelectItem>
                      <SelectItem value="Applied">Applied</SelectItem>
                      <SelectItem value="Interviewing">Interviewing</SelectItem>
                      <SelectItem value="Offer">Offer</SelectItem>
                      <SelectItem value="Rejected">Rejected</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-3 flex justify-end gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setViewApp(app)}>
                    <Edit className="w-4 h-4" />
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => {
                    window.location.href = `mailto:?subject=Follow UP: ${app.role} Application - ${app.company}&body=Hi Hiring Team,%0D%0A%0D%0AI am following up on my application...`;
                  }}>
                    <Mail className="w-4 h-4 mr-2" /> Follow Up
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Dialog open={!!viewApp} onOpenChange={(open) => !open && setViewApp(null)}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewApp?.role} at {viewApp?.company}</DialogTitle>
            <DialogDescription>Review application details</DialogDescription>
          </DialogHeader>
          {viewApp && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <div className="text-sm font-medium">Source</div>
                <Select value={viewApp.source || "Unknown"} onValueChange={async (newSource) => {
                  try {
                    await updateDoc(doc(db, "users", user!.uid, "applications", viewApp.id), { source: newSource });
                    setViewApp({ ...viewApp, source: newSource });
                  } catch (e) {
                    handleFirestoreError(e, OperationType.UPDATE, `users/${user!.uid}/applications/${viewApp.id}`);
                  }
                }}>
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Select application source" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Unknown">Unknown</SelectItem>
                    <SelectItem value="LinkedIn">LinkedIn</SelectItem>
                    <SelectItem value="Indeed">Indeed</SelectItem>
                    <SelectItem value="Glassdoor">Glassdoor</SelectItem>
                    <SelectItem value="Greenhouse">Greenhouse</SelectItem>
                    <SelectItem value="Lever">Lever</SelectItem>
                    <SelectItem value="Workday">Workday</SelectItem>
                    <SelectItem value="Company Website">Company Website</SelectItem>
                    <SelectItem value="Referral">Referral</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2 pt-2">
                <div className="text-sm font-medium">Application History & Tracking</div>
                <div className="bg-zinc-50 border rounded-xl overflow-hidden text-sm">
                  <div className="flex flex-col gap-3 p-4 border-b bg-white">
                    <div className="flex items-center justify-between">
                      <h4 className="font-semibold text-zinc-800">Schedule Follow-up</h4>
                      {viewApp?.followUpDate && (
                         <div className="text-xs text-blue-600 bg-blue-50 px-2 py-1 rounded-full font-medium">
                           Follow-up Set: {new Date(viewApp.followUpDate).toLocaleString()}
                         </div>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <Input 
                        type="datetime-local" 
                        id="followup-time"
                        className="w-auto h-8 text-xs" 
                        onChange={async (e) => {
                          if (!e.target.value) return;
                          try {
                            const newDate = new Date(e.target.value).getTime();
                            await updateDoc(doc(db, "users", user!.uid, "applications", viewApp.id), { 
                              followUpDate: newDate,
                              updatedAt: new Date().getTime() 
                            });
                            setViewApp({ ...viewApp, followUpDate: newDate });
                          } catch (err) {
                            handleFirestoreError(err, OperationType.UPDATE, `users/${user!.uid}/applications/${viewApp.id}`);
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="p-4 border-b space-y-3 bg-white border-t">
                    <div className="flex items-center gap-3">
                      <Select value={newStatus} onValueChange={setNewStatus}>
                        <SelectTrigger className="w-[140px] h-8">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Saved">Saved</SelectItem>
                          <SelectItem value="Applied">Applied</SelectItem>
                          <SelectItem value="Interviewing">Interviewing</SelectItem>
                          <SelectItem value="Offer">Offer</SelectItem>
                          <SelectItem value="Rejected">Rejected</SelectItem>
                        </SelectContent>
                      </Select>
                      <Textarea
                        value={newNote}
                        onChange={(e) => setNewNote(e.target.value)}
                        placeholder="Add a detailed note or status update..."
                        className="h-10 min-h-[40px] resize-none"
                      />
                      <Button size="sm" onClick={addHistoryNote} disabled={!newNote.trim()}>
                        <Plus className="w-4 h-4 mr-1" /> Add
                      </Button>
                    </div>
                  </div>
                  <div className="p-4 max-h-[400px] overflow-y-auto">
                    {history.length === 0 ? (
                       <div className="text-zinc-500 text-center italic py-4">No history notes yet.</div>
                    ) : (
                      <div className="relative border-l-2 border-zinc-100 ml-3 space-y-6 py-2">
                        {history.map((h, i) => (
                          <div key={h.id || i} className="relative pl-6">
                             <div className={`absolute top-1.5 -left-[7px] w-3 h-3 rounded-full ring-4 ring-white ${
                               i === 0 ? 'bg-blue-500' : 
                               h.status === 'Rejected' ? 'bg-red-400' :
                               h.status === 'Offer' ? 'bg-green-500' :
                               h.status === 'Interviewing' ? 'bg-purple-500' :
                               h.status === 'Applied' ? 'bg-amber-400' : 'bg-zinc-300'
                             }`} />
                             
                             <div className="flex flex-col gap-1">
                               <div className="flex items-center gap-3">
                                 <span className="font-semibold text-zinc-800 text-sm">{h.status}</span>
                                 <div className="flex items-center gap-1 text-xs text-zinc-500 font-medium">
                                   <Clock className="w-3 h-3" />
                                   {h.createdAt?.toDate ? h.createdAt.toDate().toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Just now'}
                                 </div>
                               </div>
                               {h.note && (
                                 <div className="text-sm text-zinc-600 whitespace-pre-wrap bg-zinc-50 border border-zinc-100 p-3 rounded-lg mt-1 shadow-sm">
                                   {h.note}
                                 </div>
                               )}
                             </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-4">
                <div className="text-sm font-medium">Job Description</div>
                <div className="text-sm text-zinc-600 bg-zinc-50 p-3 rounded border whitespace-pre-wrap">
                  {viewApp.jobDescription || "No description saved."}
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-medium">Cover Letter Used</div>
                  {viewApp.coverLetter && (
                    <Button variant="outline" size="sm" onClick={() => generatePDF(viewApp.coverLetter, `${viewApp.company}_Cover_Letter.pdf`)}>
                      <Download className="w-4 h-4 mr-2" /> Download Cover Letter
                    </Button>
                  )}
                </div>
                <Textarea 
                  readOnly 
                  value={viewApp.coverLetter || "No cover letter generated."} 
                  className="min-h-[200px] text-sm font-serif p-4"
                />
              </div>
              {viewResumeContent && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-medium">Tailored Resume Used</div>
                    <Button variant="outline" size="sm" onClick={() => generatePDF(viewResumeContent, `${viewApp.company}_Resume.pdf`)}>
                      <Download className="w-4 h-4 mr-2" /> Download Tailored Resume
                    </Button>
                  </div>
                  <Textarea 
                    readOnly 
                    value={viewResumeContent} 
                    className="min-h-[300px] text-sm font-mono p-4 bg-zinc-50"
                  />
                </div>
              )}
            </div>
          )}
          <DialogFooter className="flex justify-between items-center sm:justify-between w-full">
            <Button variant="outline" onClick={() => {
              const subject = encodeURIComponent(`Draft Application: ${viewApp.role} at ${viewApp.company}`);
              const body = encodeURIComponent(`Job Link: ${viewApp.jobUrl || 'N/A'}\n\nCover Letter:\n${viewApp.coverLetter || 'N/A'}\n\nResume:\n${viewResumeContent || 'N/A'}`);
              window.location.href = `mailto:${user?.email}?subject=${subject}&body=${body}`;
            }}>
              <Mail className="w-4 h-4 mr-2" />
              Email to Me
            </Button>
            <Button onClick={() => setViewApp(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={isAddingApp} onOpenChange={setIsAddingApp}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add New Application</DialogTitle>
            <DialogDescription>Manually track an application you've submitted.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Company Name</Label>
              <Input 
                value={newAppCompany} 
                onChange={e => setNewAppCompany(e.target.value)} 
                placeholder="e.g. Google" 
              />
            </div>
            <div className="space-y-2">
              <Label>Job Role</Label>
              <Input 
                value={newAppRole} 
                onChange={e => setNewAppRole(e.target.value)} 
                placeholder="e.g. Software Engineer" 
              />
            </div>
            <div className="space-y-2">
              <Label>Source</Label>
              <Select value={newAppSource} onValueChange={setNewAppSource}>
                <SelectTrigger>
                  <SelectValue placeholder="Select application source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LinkedIn">LinkedIn</SelectItem>
                  <SelectItem value="Indeed">Indeed</SelectItem>
                  <SelectItem value="Glassdoor">Glassdoor</SelectItem>
                  <SelectItem value="Greenhouse">Greenhouse</SelectItem>
                  <SelectItem value="Lever">Lever</SelectItem>
                  <SelectItem value="Workday">Workday</SelectItem>
                  <SelectItem value="Company Website">Company Website</SelectItem>
                  <SelectItem value="Referral">Referral</SelectItem>
                  <SelectItem value="Other">Other</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Job Posting URL (Optional)</Label>
              <Input 
                value={newAppUrl} 
                onChange={e => setNewAppUrl(e.target.value)} 
                placeholder="https://..." 
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsAddingApp(false)}>Cancel</Button>
            <Button onClick={addNewApplication} disabled={!newAppCompany.trim() || !newAppRole.trim() || !newAppSource}>
              Save Application
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
