/**
 * src/agent/core/agent.ts — the AgentCore: tool registry + run loop.
 *
 * Responsibilities (and ONLY these):
 *  - hold the strict tool registry (contracts/tools.ts)
 *  - validate LLM-proposed calls against the zod `.strict()` schemas
 *  - route read tools to `agent_preview` (inline execution in SQL)
 *  - route write tools to `agent_preview` → ProposalEnvelope (pause & preview)
 *  - never execute writes itself; execution goes through the typed proposal
 *    lifecycle (confirmation.ts + AgentPorts.execute)
 *
 * The LLM is a *proposal* engine, never an executor (blueprint §10).
 */

import type {
  AgentContext,
  AgentTool,
  PreviewResponse,
  ProposalEnvelope,
  ReadEnvelope,
} from './types.ts';
import { AgentRpcError } from './errors.ts';
import { TOOL_REGISTRY } from '../tools/registry.ts';

/** One LLM-proposed tool call. */
export interface ToolCall {
  readonly name: string;
  readonly params: Record<string, unknown>;
}

/** What the run loop hands back to the orchestration layer. */
export type ToolCallOutcome =
  | { readonly kind: 'read'; readonly envelope: ReadEnvelope }
  | { readonly kind: 'proposal'; readonly envelope: ProposalEnvelope };

export class AgentCore {
  private readonly tools = new Map<string, AgentTool>();

  /** Defaults to the canonical registry (tools/registry.ts ≡ agent_tool_meta). */
  constructor(tools: readonly AgentTool[] = TOOL_REGISTRY as readonly AgentTool[]) {
    for (const t of tools) {
      if (this.tools.has(t.name)) {
        throw new Error(`AgentCore: duplicate tool name ${t.name}`);
      }
      this.tools.set(t.name, t);
    }
  }

  /** All registered tools (for the prompt catalogue). */
  listTools(): AgentTool[] {
    return [...this.tools.values()];
  }

  getTool(name: string): AgentTool | undefined {
    return this.tools.get(name);
  }

  /**
   * Validates + routes one LLM-proposed call.
   *
   * Validation order mirrors the SQL layer so client-side errors surface
   * before a round-trip:
   *  1. unknown tool            → AgentRpcError 45014
   *  2. role not allowed        → AgentRpcError 45014
   *  3. zod `.strict()` parse   → AgentRpcError 22023 (with the zod issues)
   *  4. dispatch to the port
   *
   * `runId` (when provided) is threaded into `agent_preview(p_run_id)` so the
   * SQL layer keys its `agent_run_events` rows to the run — the resumable SSE
   * channel replays strictly by `run_id` + monotonic id (blueprint §11.5).
   */
  async call(
    call: ToolCall,
    ctx: AgentContext,
    runId?: string | null,
  ): Promise<ToolCallOutcome> {
    const tool = this.tools.get(call.name);
    if (!tool) {
      throw new AgentRpcError('45014', `tool_denied: unknown tool ${call.name}`);
    }
    if (!tool.allowedRoles.includes(ctx.role)) {
      throw new AgentRpcError(
        '45014',
        `tool_denied: role ${ctx.role} cannot use ${tool.name}`,
      );
    }

    const parsed = tool.inputSchema.safeParse(call.params);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ');
      throw new AgentRpcError('22023', `invalid param: ${detail}`);
    }

    const response: PreviewResponse = await ctx.ports.preview(
      tool.name,
      parsed.data as Record<string, unknown>,
      runId ?? null,
      900,
    );

    if (response.mode === 'read') {
      return { kind: 'read', envelope: response };
    }
    return { kind: 'proposal', envelope: response };
  }
}