import { Outlet, useNavigate } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { TooltipProvider } from '@/components/ui/tooltip';
import { UpdateDialog } from '@/components/UpdateDialog';
import { useUser } from '@/context/user/UserContext';

/** The screen for people limited to BD Pipeline: their name and Sign out, no menu. */
export function BdOnlyLayout() {
  const { currentUser, logout } = useUser();
  const navigate = useNavigate();
  const name = (currentUser as any)?.fullName || currentUser?.name || currentUser?.email;
  const signOut = async () => { await logout(); navigate('/auth'); };
  return (
    <TooltipProvider>
      <UpdateDialog />
      <div className="flex h-screen flex-col bg-[#f3f5f8] dark:bg-gray-950">
        <header className="flex items-center gap-3 border-b bg-card px-4 py-2 print:hidden">
          <span className="mr-auto text-sm font-bold text-[#0F2041] dark:text-foreground">PACT</span>
          <span className="truncate text-sm font-medium">{name}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void signOut()}><LogOut className="mr-1 h-4 w-4" />Sign out</Button>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto"><Outlet /></main>
      </div>
    </TooltipProvider>
  );
}
