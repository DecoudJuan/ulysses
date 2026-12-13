import { useChat } from "@ai-sdk/react";
import { savedAgentLang } from "../lib/prefs";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import type { MeshWallet } from "@meshsdk/core";
import type { Taint, UlyssesContext, UlyssesFailure, WalletState } from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { executeUlyssesTool, type ToolExecutionResult } from "./executeUlyssesTool";
import type { useApprovalQueue } from "./useApprovalQueue";
import { userMessage } from "../lib/userMessage";

export function useUlyssesChat(ctx: {
  ulyssesCtx: UlyssesContext;
  record: DeploymentRecord;
  wallet: WalletState | null;
  agentWallet: MeshWallet;
  agentKeyHash: string;
  agentAddress: string;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange?: () => void;
  onClauseTriggered?: (clause: UlyssesFailure) => void;
  onPaymentPhaseChange?: (inFlight: boolean) => void;
  onPaymentSucceeded?: () => void;
  onTxConfirmed?: () => void;
  onSelfFreeze?: (freezeTx: string | null, taint: Taint) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
}) {
  const chat = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat", body: () => ({ lang: savedAgentLang() }) }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall: async ({ toolCall }) => {
      // Every tool call must get an output: an exception left unanswered puts
      // the chat in "error" with the tool stuck on "…", and the provider
      // refuses later turns that carry a tool call without a result.
      let result: ToolExecutionResult;
      try {
        result = await executeUlyssesTool(
          {
            toolName: toolCall.toolName,
            toolCallId: toolCall.toolCallId,
            input: toolCall.input,
          },
          {
            ulyssesCtx: ctx.ulyssesCtx,
            record: ctx.record,
            wallet: ctx.wallet,
            agentWallet: ctx.agentWallet,
            agentKeyHash: ctx.agentKeyHash,
            agentAddress: ctx.agentAddress,
            onWalletChange: ctx.onWalletChange,
            onApprovalNeeded: (req) => ctx.approvals.request(req),
            onHistoryChange: ctx.onHistoryChange,
            onClauseTriggered: ctx.onClauseTriggered,
            onPaymentPhaseChange: ctx.onPaymentPhaseChange,
            onPaymentSucceeded: ctx.onPaymentSucceeded,
            onTxConfirmed: ctx.onTxConfirmed,
            isApprovalPendingOrRecent: ctx.approvals.isPendingOrRecent,
            updateApprovalTx: ctx.approvals.updateRequest,
            dropApproval: (id) => ctx.approvals.resolve(id, { expired: true }),
            onSelfFreeze: ctx.onSelfFreeze,
          },
        );
      } catch (err) {
        console.error(err);
        result = { errorText: userMessage(err, { payer: "agent", fallback: "No pudimos leer la red. Probá de nuevo." }) };
      }
      if (result.errorText !== undefined) {
        chat.addToolOutput({
          tool: toolCall.toolName as never,
          toolCallId: toolCall.toolCallId,
          state: "output-error",
          errorText: result.errorText,
        });
      } else {
        chat.addToolOutput({
          tool: toolCall.toolName as never,
          toolCallId: toolCall.toolCallId,
          output: result.output,
        });
      }
    },
  });

  return chat;
}
