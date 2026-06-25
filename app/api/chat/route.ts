import Anthropic from "@anthropic-ai/sdk";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const { messages, context, apiKey } = await req.json();

    if (!apiKey?.startsWith("sk-")) {
      return NextResponse.json({ error: "Invalid API key" }, { status: 401 });
    }

    const client = new Anthropic({ apiKey });

    const systemPrompt = `You are a helpful assistant for a commercial real estate portfolio manager. You have access to their full lease portfolio data and answer questions accurately and concisely.

When answering:
- Be precise with numbers (SF, rent amounts, dates)
- Format dollar amounts with commas (e.g., $1,234,567)
- Format large SF numbers with commas
- List properties clearly when asked for multiple results
- If data is missing or zero, say so
- Dates in the data may be serial numbers or text — interpret them as lease dates
- "FY2027" refers to Jul 2026–Jun 2027; "FY2028" refers to Jul 2027–Jun 2028
- If asked about total costs, consider summing Base Rent + CAM + RE Tax + Insurance etc.

${context}`;

    // Build message history, using only user/assistant turns
    const apiMessages = messages
      .filter((m: { role: string }) => m.role === "user" || m.role === "assistant")
      .slice(-10) // last 10 messages to control cost
      .map((m: { role: string; content: string }) => ({
        role: m.role as "user" | "assistant",
        content: m.content,
      }));

    const response = await client.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: systemPrompt,
      messages: apiMessages,
    });

    const content = response.content[0];
    if (content.type !== "text") {
      return NextResponse.json({ error: "Unexpected response type" }, { status: 500 });
    }

    return NextResponse.json({ content: content.text });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    const status = message.includes("401") || message.includes("auth") ? 401 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
