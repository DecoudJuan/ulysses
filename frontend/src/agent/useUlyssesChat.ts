import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import type { MeshWallet } from "@meshsdk/core";
import type { Taint, UlyssesContext, UlyssesFailure, WalletState } from "ulysses-off-chain";
import type { DeploymentRecord } from "../ulysses/deployment";
import { executeUlyssesTool } from "./executeUlyssesTool";
import type { useApprovalQueue } from "./useApprovalQueue";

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
  onSelfFreeze?: (freezeTx: string | null, taint: Taint) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
}) {
  const chat = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall: async ({ toolCall }) => {
      const result = await executeUlyssesTool(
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
          isApprovalPendingOrRecent: ctx.approvals.isPendingOrRecent,
          updateApprovalTx: ctx.approvals.updateRequest,
          onSelfFreeze: ctx.onSelfFreeze,
        },
      );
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
