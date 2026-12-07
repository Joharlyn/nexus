import type { ReactNode } from 'react';

export default function AuthenticationTemplate({ children }: { children: ReactNode }) {
  return <div className="nexus-auth-route">{children}</div>;
}
