/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { useAuth, AuthProvider } from './contexts/AuthContext';
import { 
  Briefcase, 
  Search, 
  MapPin, 
  Settings, 
  User as UserIcon, 
  LogOut,
  LayoutDashboard,
  Bot
} from 'lucide-react';
import Dashboard from './components/Dashboard';
import JobSearch from './components/JobSearch';
import Applications from './components/Applications';
import Resumes from './components/Resumes';
import AutomationAgent from './components/AutomationAgent';
import { Button } from "@/components/ui/button";

import { Toaster } from "@/components/ui/sonner";

function AppContent() {
  const { user, loading, signInWithGoogle, logout } = useAuth();
  const [activeTab, setActiveTab] = useState('dashboard');

  if (loading) {
    return <div className="h-screen w-full flex items-center justify-center">Loading...</div>;
  }

  if (!user) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-zinc-50">
        <div className="max-w-md w-full p-8 bg-white rounded-2xl shadow-xl flex flex-col items-center">
          <div className="w-16 h-16 bg-zinc-100 rounded-2xl flex items-center justify-center mb-6">
            <Briefcase className="w-8 h-8 text-black" />
          </div>
          <h1 className="text-2xl font-semibold mb-2">AutoHire Framework</h1>
          <p className="text-zinc-500 mb-8 text-center">Automate your job search, tailoring, and tracking.</p>
          <Button onClick={signInWithGoogle} className="w-full" size="lg">
            Sign in with Google
          </Button>
        </div>
      </div>
    );
  }

  const renderContent = () => {
    switch (activeTab) {
      case 'dashboard': return <Dashboard />;
      case 'search': return <JobSearch />;
      case 'applications': return <Applications />;
      case 'resumes': return <Resumes />;
      case 'automation': return <AutomationAgent />;
      default: return <Dashboard />;
    }
  };

  return (
    <div className="flex h-screen bg-zinc-50 overflow-hidden text-sm">
      {/* Sidebar */}
      <div className="w-64 bg-white border-r border-zinc-200 flex flex-col h-full">
        <div className="p-4 pt-6 pb-6 flex items-center gap-3">
          <div className="w-8 h-8 bg-black rounded-lg flex items-center justify-center">
            <Briefcase className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-base tracking-tight">AutoHire</span>
        </div>
        
        <div className="flex-1 px-3 py-2 flex flex-col gap-1">
          <button 
            onClick={() => setActiveTab('dashboard')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${activeTab === 'dashboard' ? 'bg-zinc-100 font-medium' : 'text-zinc-600 hover:bg-zinc-50'}`}
          >
            <LayoutDashboard className="w-4 h-4" />
            Dashboard
          </button>
          <button 
            onClick={() => setActiveTab('search')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${activeTab === 'search' ? 'bg-zinc-100 font-medium' : 'text-zinc-600 hover:bg-zinc-50'}`}
          >
            <Search className="w-4 h-4" />
            Find Jobs (Manual)
          </button>
          <button 
            onClick={() => setActiveTab('automation')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${activeTab === 'automation' ? 'bg-indigo-50 font-medium text-indigo-900' : 'text-zinc-600 hover:bg-zinc-50'}`}
          >
            <Bot className="w-4 h-4" />
            24/7 Agent
          </button>
          <button 
            onClick={() => setActiveTab('applications')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${activeTab === 'applications' ? 'bg-zinc-100 font-medium' : 'text-zinc-600 hover:bg-zinc-50'}`}
          >
            <MapPin className="w-4 h-4" />
            Applications
          </button>
          <button 
            onClick={() => setActiveTab('resumes')}
            className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors ${activeTab === 'resumes' ? 'bg-zinc-100 font-medium' : 'text-zinc-600 hover:bg-zinc-50'}`}
          >
            <UserIcon className="w-4 h-4" />
            Resumes & Profile
          </button>
        </div>

        <div className="p-4 border-t border-zinc-200">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-8 h-8 rounded-full bg-zinc-200 flex items-center justify-center overflow-hidden">
              {user.photoURL ? (
                <img src={user.photoURL} alt={user.displayName || 'User'} className="w-full h-full object-cover" />
              ) : (
                <UserIcon className="w-4 h-4 text-zinc-500" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-xs truncate">{user.displayName}</p>
              <p className="text-zinc-500 text-[10px] truncate">{user.email}</p>
            </div>
          </div>
          <Button variant="outline" size="sm" className="w-full flex items-center justify-center gap-2" onClick={logout}>
            <LogOut className="w-3 h-3" />
            Sign Out
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto flex flex-col bg-zinc-50">
          <div className="p-8 max-w-6xl mx-auto w-full">
            {renderContent()}
          </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
      <Toaster position="top-center" />
    </AuthProvider>
  );
}
