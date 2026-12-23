function App() {
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800 bg-slate-900 px-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold tracking-tight text-slate-100">
            RequestMonkey
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="rounded border border-slate-700 bg-slate-800/70 px-2.5 py-1 text-xs text-slate-400">
            Environment: None
          </div>
        </div>
      </header>

      {/* Main Layout */}
      <div className="flex min-h-0 flex-1">
        {/* Sidebar Placeholder */}
        <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900/60">
          <div className="flex h-10 items-center justify-between border-b border-slate-800 px-3">
            <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
              Collections
            </span>
          </div>
          <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-slate-500">
            Workspace and collections will appear here.
          </div>
        </aside>

        {/* Request & Response Area */}
        <main className="flex min-w-0 flex-1 flex-col">
          {/* Request Bar Placeholder */}
          <section className="flex items-center gap-2 border-b border-slate-800 bg-slate-900/30 p-3">
            <div className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs font-semibold text-emerald-400">
              GET
            </div>
            <input
              type="text"
              disabled
              placeholder="https://api.example.com/v1/resource"
              aria-label="Request URL"
              className="flex-1 rounded border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-sm text-slate-200 placeholder:text-slate-500 disabled:cursor-not-allowed disabled:opacity-60"
            />
            <button
              type="button"
              disabled
              className="rounded bg-blue-600 px-4 py-1.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              Send
            </button>
          </section>

          {/* Request Editor Area Placeholder */}
          <section className="flex min-h-0 flex-1 flex-col border-b border-slate-800">
            <div className="flex items-center gap-4 border-b border-slate-800 px-4 py-2 text-xs font-medium text-slate-400">
              <span className="text-slate-200">Params</span>
              <span>Headers</span>
              <span>Body</span>
              <span>Auth</span>
            </div>
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">
              Request configuration area
            </div>
          </section>

          {/* Response Area Placeholder */}
          <section className="flex min-h-0 flex-1 flex-col bg-slate-950">
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2">
              <span className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Response
              </span>
              <span className="text-xs text-slate-500">
                Status • Time • Size
              </span>
            </div>
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">
              Response details will appear here.
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}

export default App;
