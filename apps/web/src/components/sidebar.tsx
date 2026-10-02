import Link from "next/link";

const navigation = [
  { name: "Dashboard", href: "/dashboard" },
  { name: "APIs", href: "/apis" },
  { name: "Workflows", href: "/workflows" },
  { name: "Executions", href: "/executions" },
  { name: "Settings", href: "/settings" },
];

export function Sidebar() {
  return (
    <aside className="flex min-h-screen w-64 flex-col border-r border-zinc-800 bg-zinc-950 p-6">
      <div className="mb-10">
        <h1 className="text-2xl font-semibold tracking-tight text-white">
          NEXUS
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          API Orchestration Platform
        </p>
      </div>

      <nav className="space-y-2">
        {navigation.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="block rounded-lg px-4 py-3 text-sm text-zinc-300 transition hover:bg-zinc-900 hover:text-white"
          >
            {item.name}
          </Link>
        ))}
      </nav>
    </aside>
  );
}