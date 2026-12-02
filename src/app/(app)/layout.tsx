import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { DataProvider } from "@/components/DataProvider";
import { Sidebar } from "@/components/Sidebar";
import { sampleDataset, type Dataset } from "@/lib/data";
import { getViewer } from "@/lib/server/auth";
import { authEnabled, datasetFor } from "@/lib/server/google-ads";

const EMPTY: Dataset = { source: "live", clients: [], campaigns: [] };

/**
 * Everything behind sign-in. Decides per request who is looking and what
 * they may see:
 * - Google credentials not set up yet: open demo on sample data.
 * - Signed-in client: only the accounts their own Google login brought in.
 * - Signed-in admin: every client's accounts (sample data until there are any).
 */
async function App({ children }: { children: React.ReactNode }) {
  await connection();
  const viewer = authEnabled() ? await getViewer() : null;
  if (authEnabled() && !viewer) redirect("/login");

  const live = viewer ? await datasetFor(viewer) : null;
  // Sample data is for the open demo and for an admin with no clients yet; nobody else should see made-up accounts.
  const dataset = live ?? (!viewer || viewer.role === "admin" ? sampleDataset : EMPTY);

  return (
    <DataProvider dataset={dataset} viewer={viewer}>
      <div className="min-h-screen lg:flex">
        <Sidebar />
        <main className="min-w-0 flex-1">
          <div className="mx-auto max-w-[1280px] px-4 py-6 sm:px-8">{children}</div>
        </main>
      </div>
    </DataProvider>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense>
      <App>{children}</App>
    </Suspense>
  );
}
