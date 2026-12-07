import { AuthGuard } from '@/components/auth-guard';
import { Sidebar } from '@/components/sidebar';

export default function PlatformLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <AuthGuard>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] focus:rounded-lg focus:bg-cyan-200 focus:px-4 focus:py-2 focus:text-zinc-950">Skip to main content</a>
      <div className="nexus-platform flex min-h-dvh flex-col bg-[#090c10] text-white lg:flex-row">
        <Sidebar />
        <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:p-10">
          {children}
        </main>
      </div>
    </AuthGuard>
  );
}
