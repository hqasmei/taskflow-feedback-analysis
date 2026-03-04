import Chat from "@/components/Chat";

export default function Home() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 p-4 dark:bg-zinc-950">
      <main className="w-full max-w-2xl">
        <div className="mb-8 text-center">
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
            TaskFlow Feedback Analysis
          </h1>
          <p className="mt-2 text-zinc-600 dark:text-zinc-400">
            Analyze customer feedback with AI
          </p>
        </div>
        <Chat />
      </main>
    </div>
  );
}
