import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useAuth } from "../contexts/AuthContext";
import { useEffect, useState } from "react";
import { collection, onSnapshot, query, orderBy } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "../lib/firebase";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer } from "recharts";
import { Briefcase, CheckCircle2, Clock } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export default function Dashboard() {
  const { user } = useAuth();
  const [applications, setApplications] = useState<any[]>([]);

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, "users", user.uid, "applications"),
      orderBy("createdAt", "desc")
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setApplications(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/applications`);
    });
    return unsubscribe;
  }, [user]);

  const totalApplied = applications.filter(a => a.status === 'Applied').length;
  const totalInterviewing = applications.filter(a => a.status === 'Interviewing').length;
  const totalOffers = applications.filter(a => a.status === 'Offer').length;

  const chartData = [
    { name: 'Saved', count: applications.filter(a => a.status === 'Saved').length },
    { name: 'Applied', count: totalApplied },
    { name: 'Interviewing', count: totalInterviewing },
    { name: 'Offer', count: totalOffers },
    { name: 'Rejected', count: applications.filter(a => a.status === 'Rejected').length },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
        <p className="text-zinc-500">Overview of your job search progress.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Applied</CardTitle>
            <Briefcase className="h-4 w-4 text-zinc-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalApplied}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Interviewing</CardTitle>
            <Clock className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalInterviewing}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Offers</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{totalOffers}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <Card className="col-span-4">
          <CardHeader>
            <CardTitle>Pipeline Overview</CardTitle>
          </CardHeader>
          <CardContent className="pl-2">
            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%" minHeight={300} minWidth={100}>
                <BarChart data={chartData}>
                  <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `${value}`} />
                  <Tooltip cursor={{ fill: 'transparent' }} />
                  <Bar dataKey="count" fill="currentColor" radius={[4, 4, 0, 0]} className="fill-black" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card className="col-span-3">
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
            <CardDescription>Your latest job applications</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-8">
              {applications.slice(0, 5).map(app => (
                <div key={app.id} className="flex items-center">
                  <div className="ml-4 space-y-1">
                    <p className="text-sm font-medium leading-none">{app.role}</p>
                    <p className="text-sm text-zinc-500">{app.company}</p>
                  </div>
                  <div className="ml-auto font-medium">
                    <Badge variant={app.status === 'Offer' ? 'default' : app.status === 'Rejected' ? 'destructive' : 'secondary'}>
                      {app.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-1">
        <Card>
          <CardHeader>
            <CardTitle>Upcoming Follow-ups</CardTitle>
            <CardDescription>Applications needing your attention soon</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {applications
                .filter(a => a.followUpDate)
                .sort((a, b) => a.followUpDate - b.followUpDate)
                .slice(0, 5)
                .map(app => (
                  <div key={app.id} className="flex items-center justify-between p-3 border rounded-lg hover:bg-zinc-50 transition-colors">
                    <div className="flex items-center gap-3">
                      <div className="bg-blue-100 text-blue-700 p-2 rounded-full">
                        <Clock className="w-4 h-4" />
                      </div>
                      <div>
                        <p className="font-semibold text-sm">{app.role} at {app.company}</p>
                        <p className="text-xs text-zinc-500">Scheduled: {new Date(app.followUpDate).toLocaleString()}</p>
                      </div>
                    </div>
                    <Badge variant="outline">{app.status}</Badge>
                  </div>
              ))}
              {applications.filter(a => a.followUpDate).length === 0 && (
                <div className="text-center text-sm text-zinc-500 italic py-4">
                  No upcoming follow-ups scheduled. Find an application and set a follow-up date to see it here.
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
