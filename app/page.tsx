"use client";

import { useState, useRef, useEffect } from "react";
import * as XLSX from "xlsx";

interface Message {
  role: "user" | "assistant";
  content: string;
}

interface PortfolioData {
  properties: Record<string, string | number | null>[];
  summary: string;
  loadedAt: string;
}

function parsePortfolioExcel(buffer: ArrayBuffer): PortfolioData {
  const wb = XLSX.read(buffer, { type: "array", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows: unknown[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }) as unknown[][];

  if (rows.length < 2) throw new Error("Spreadsheet appears empty");

  const headers = (rows[0] as string[]);

  const staticCols = [
    "Lease ID", "Profit Center", "Record Type", "Lease Status", "Affiliated",
    "Business Line", "RVP", "Address", "City", "ST/PRV", "Zip Code",
    "Submarket", "Country", "Rentable Area", "Building Area", "Land Area",
    "Property Type", "# of Dock Doors", "Total Trailer Parking", "Office SF",
    "Food Grade", "Clear Height", "Is Month to Month",
    "Original Commencement", "Commencement", "Expiration",
    "Tenant Name", "Landlord Name", "True Owner",
  ];

  const staticIdxs = staticCols
    .map((col) => headers.findIndex((h) => h === col))
    .filter((i) => i !== -1);

  const financialCategories: Record<string, string> = {
    "Base Rent Exp (RE) - Building": "Base Rent Building",
    "Base Rent Exp (RE) - Affiliate": "Base Rent Affiliate",
    "Base Rent Exp (RE) - Parking": "Base Rent Parking",
    "Base Rent Exp (RE) - Bldg MTM": "Base Rent MTM",
    "Variable CAM/Operating Expense": "Variable CAM",
    "Fixed CAM": "Fixed CAM",
    "RE Tax Expense (RE)": "RE Tax",
    "Insurance Expense (RE)": "Insurance",
    "Management Fee Expense (RE)": "Management Fee",
    "Capital Reserve": "Capital Reserve",
    "Amortized TI": "Amortized TI",
  };

  const financialIdxs: { label: string; startIdx: number }[] = [];
  for (const [pattern, label] of Object.entries(financialCategories)) {
    const idx = headers.findIndex((h) => h.startsWith(pattern) && h.includes("07/2026"));
    if (idx !== -1) financialIdxs.push({ label, startIdx: idx });
  }

  const formatCell = (v: unknown): string | number | null => {
    if (v === null || v === undefined || v === "") return null;
    if (v instanceof Date) {
      return `${v.getMonth() + 1}/${v.getDate()}/${v.getFullYear()}`;
    }
    return v as string | number;
  };

  const parseNum = (v: unknown): number => {
    if (!v) return 0;
    if (v instanceof Date) return 0;
    const n = parseFloat(String(v).replace(/[$,]/g, ""));
    return isNaN(n) ? 0 : n;
  };

  const properties: Record<string, string | number | null>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] as unknown[];
    if (!row[0]) continue;

    const prop: Record<string, string | number | null> = {};

    for (const idx of staticIdxs) {
      if (idx < row.length) prop[headers[idx] as string] = formatCell(row[idx]);
    }

    for (const { label, startIdx } of financialIdxs) {
      let fy27 = 0, fy28 = 0;
      for (let m = 0; m < 12; m++) fy27 += parseNum(row[startIdx + m]);
      for (let m = 12; m < 24; m++) fy28 += parseNum(row[startIdx + m]);
      prop[`${label} FY2027`] = Math.round(fy27);
      prop[`${label} FY2028`] = Math.round(fy28);
    }

    properties.push(prop);
  }

  const totalSF = properties.reduce((s, p) => s + (Number(p["Rentable Area"]) || 0), 0);
  const states = [...new Set(properties.map((p) => p["ST/PRV"]).filter(Boolean))].sort();
  const fy27Rent = properties.reduce((s, p) => s + (Number(p["Base Rent Building FY2027"]) || 0), 0);
  const fy28Rent = properties.reduce((s, p) => s + (Number(p["Base Rent Building FY2028"]) || 0), 0);

  const summary = `${properties.length} leases | ${(totalSF / 1_000_000).toFixed(1)}M SF | States: ${states.join(", ")} | FY2027 Base Rent: $${(fy27Rent / 1_000_000).toFixed(1)}M | FY2028: $${(fy28Rent / 1_000_000).toFixed(1)}M`;

  return { properties, summary, loadedAt: new Date().toLocaleDateString() };
}

function buildContext(data: PortfolioData, question: string): string {
  const compact = data.properties.map((p) => {
    const entry: Record<string, string | number | null> = {
      id: p["Lease ID"],
      address: p["Address"],
      city: p["City"],
      state: p["ST/PRV"],
      submarket: p["Submarket"],
      sf: p["Rentable Area"],
      type: p["Property Type"],
      status: p["Lease Status"],
      mtm: p["Is Month to Month"],
      commenced: p["Commencement"],
      expires: p["Expiration"],
      tenant: p["Tenant Name"],
      landlord: p["Landlord Name"],
      owner: p["True Owner"],
      rvp: p["RVP"],
      businessLine: p["Business Line"],
      clearHeight: p["Clear Height"],
      docks: p["# of Dock Doors"],
      trailerParking: p["Total Trailer Parking"],
    };
    for (const key of Object.keys(p)) {
      if ((key.includes("FY2027") || key.includes("FY2028")) && Number(p[key]) !== 0) {
        entry[key] = p[key];
      }
    }
    return entry;
  });

  return `PORTFOLIO SUMMARY: ${data.summary} (as of ${data.loadedAt})

LEASE DATA:
${JSON.stringify(compact)}

USER QUESTION: ${question}`;
}

export default function Home() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [portfolioData, setPortfolioData] = useState<PortfolioData | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [apiKeySaved, setApiKeySaved] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [fileError, setFileError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const saved = localStorage.getItem("anthropic_api_key");
    if (saved) { setApiKey(saved); setApiKeySaved(true); }
    const cachedData = localStorage.getItem("portfolio_data");
    if (cachedData) {
      try { setPortfolioData(JSON.parse(cachedData)); } catch { /* ignore */ }
    }
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  const saveApiKey = () => {
    localStorage.setItem("anthropic_api_key", apiKey);
    setApiKeySaved(true);
    setShowSettings(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileError("");
    try {
      const buffer = await file.arrayBuffer();
      const data = parsePortfolioExcel(buffer);
      setPortfolioData(data);
      localStorage.setItem("portfolio_data", JSON.stringify(data));
      setMessages((m) => [...m, {
        role: "assistant",
        content: `Portfolio loaded successfully!\n\n${data.summary}\n\nAsk me anything about your properties — lease expirations, rent totals, specific addresses, landlords, and more.`,
      }]);
    } catch (err) {
      setFileError("Could not parse the file. Make sure it's the Visual Lease export (.xlsx).");
      console.error(err);
    }
    e.target.value = "";
  };

  const sendMessage = async () => {
    if (!input.trim() || loading) return;
    if (!apiKey) { setShowSettings(true); return; }
    if (!portfolioData) { setFileError("Please upload your portfolio spreadsheet first."); return; }

    const userMsg: Message = { role: "user", content: input };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setLoading(true);
    if (textareaRef.current) textareaRef.current.style.height = "auto";

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: newMessages,
          context: buildContext(portfolioData, input),
          apiKey,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      setMessages((m) => [...m, { role: "assistant", content: data.content }]);
    } catch (err) {
      setMessages((m) => [...m, {
        role: "assistant",
        content: `Error: ${err instanceof Error ? err.message : "Something went wrong. Check your API key."}`,
      }]);
    } finally {
      setLoading(false);
    }
  };

  const isReady = apiKeySaved && !!portfolioData;
  const suggestedQuestions = [
    "Which leases expire in 2026?",
    "What's our total SF in California?",
    "Which properties are month-to-month?",
    "Show me all Prologis leases",
    "What's the total base rent for FY2027?",
    "Which markets have the most square footage?",
  ];

  return (
    <div className="flex flex-col h-full max-w-2xl mx-auto">
      {/* Header */}
      <div className="bg-[#1e3a5f] text-white px-4 py-3 flex items-center justify-between shadow-md flex-shrink-0">
        <div className="min-w-0">
          <h1 className="font-semibold text-base leading-tight">Portfolio Assistant</h1>
          {portfolioData && (
            <p className="text-xs text-blue-200 truncate">{portfolioData.summary.split("|")[0].trim()}</p>
          )}
        </div>
        <div className="flex gap-2 flex-shrink-0 ml-2">
          <button
            onClick={() => fileRef.current?.click()}
            className="text-xs bg-white/20 hover:bg-white/30 active:bg-white/40 px-3 py-1.5 rounded-full transition-colors"
          >
            {portfolioData ? "Update" : "Load Data"}
          </button>
          <button
            onClick={() => setShowSettings(true)}
            className="text-xs bg-white/20 hover:bg-white/30 active:bg-white/40 px-3 py-1.5 rounded-full transition-colors"
          >
            {apiKeySaved ? "⚙️" : "API Key"}
          </button>
        </div>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" className="hidden" onChange={handleFileUpload} />
      </div>

      {/* Settings modal */}
      {showSettings && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-semibold text-lg mb-1">Anthropic API Key</h2>
            <p className="text-sm text-gray-500 mb-1">Your key stays on this device only.</p>
            <p className="text-xs text-gray-400 mb-4">
              Get one at <span className="font-mono bg-gray-100 px-1 rounded">console.anthropic.com</span> → API Keys
            </p>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && saveApiKey()}
              placeholder="sk-ant-..."
              autoFocus
              className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm font-mono mb-4 focus:outline-none focus:ring-2 focus:ring-[#1e3a5f]"
            />
            <div className="flex gap-2">
              <button
                onClick={saveApiKey}
                disabled={!apiKey.startsWith("sk-")}
                className="flex-1 bg-[#1e3a5f] text-white rounded-lg py-2.5 text-sm font-medium disabled:opacity-40 active:opacity-80"
              >
                Save Key
              </button>
              <button
                onClick={() => setShowSettings(false)}
                className="flex-1 border border-gray-300 rounded-lg py-2.5 text-sm active:bg-gray-50"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.length === 0 && (
          <div className="text-center py-8 text-gray-400">
            <div className="text-6xl mb-3">🏢</div>
            <p className="font-semibold text-gray-700 text-lg mb-1">Portfolio Assistant</p>
            <p className="text-sm text-gray-500 mb-5">Ask questions about your real estate portfolio</p>

            {!apiKeySaved && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3 text-left text-sm text-amber-800">
                <strong>Step 1:</strong>{" "}
                <button onClick={() => setShowSettings(true)} className="underline font-medium">Set your Anthropic API key</button>
              </div>
            )}
            {!portfolioData && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-3 text-left text-sm text-blue-800">
                <strong>{apiKeySaved ? "Step 1:" : "Step 2:"}</strong>{" "}
                <button onClick={() => fileRef.current?.click()} className="underline font-medium">Upload your portfolio spreadsheet</button>{" "}(.xlsx)
              </div>
            )}

            {isReady && (
              <div className="text-left mt-2">
                <p className="text-xs font-medium text-gray-400 uppercase tracking-wide mb-2 px-1">Suggested questions</p>
                <div className="space-y-2">
                  {suggestedQuestions.map((q) => (
                    <button
                      key={q}
                      onClick={() => setInput(q)}
                      className="block w-full text-left bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 active:bg-gray-100 transition-colors shadow-sm"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {messages.map((msg, i) => (
          <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                msg.role === "user"
                  ? "bg-[#1e3a5f] text-white rounded-br-sm"
                  : "bg-white text-gray-800 shadow-sm border border-gray-100 rounded-bl-sm"
              }`}
            >
              {msg.content}
            </div>
          </div>
        ))}

        {loading && (
          <div className="flex justify-start">
            <div className="bg-white rounded-2xl rounded-bl-sm px-4 py-3.5 shadow-sm border border-gray-100">
              <div className="flex gap-1.5 items-center">
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.3s]" />
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce [animation-delay:-0.15s]" />
                <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" />
              </div>
            </div>
          </div>
        )}

        {fileError && (
          <div className="bg-red-50 text-red-700 text-sm rounded-xl px-4 py-3 border border-red-200">
            {fileError}
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Input bar */}
      <div className="px-4 pb-safe-area-inset-bottom pb-4 pt-2 bg-gray-50 border-t border-gray-200 flex-shrink-0">
        <div className="flex gap-2 items-end bg-white rounded-2xl border border-gray-300 shadow-sm px-3 py-2 focus-within:border-[#1e3a5f] transition-colors">
          <textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              e.target.style.height = "auto";
              e.target.style.height = Math.min(e.target.scrollHeight, 120) + "px";
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); }
            }}
            placeholder={isReady ? "Ask about your portfolio..." : "Complete setup above to begin"}
            disabled={!isReady}
            rows={1}
            className="flex-1 resize-none text-sm focus:outline-none disabled:bg-transparent disabled:text-gray-400 py-1"
          />
          <button
            onClick={sendMessage}
            disabled={!input.trim() || loading || !isReady}
            className="bg-[#1e3a5f] text-white rounded-xl p-2 disabled:opacity-30 transition-opacity flex-shrink-0 active:scale-95"
          >
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 12h14M12 5l7 7-7 7" />
            </svg>
          </button>
        </div>
        <p className="text-center text-xs text-gray-400 mt-2">AI may make mistakes — verify critical numbers</p>
      </div>
    </div>
  );
}
