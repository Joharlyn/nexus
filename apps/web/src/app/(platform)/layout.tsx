import { AuthGuard } from '@/components/auth-guard';
import { WorkspaceShell } from '@/components/workspace-shell';

export default function PlatformLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <AuthGuard><WorkspaceShell>{children}</WorkspaceShell></AuthGuard>;
}
