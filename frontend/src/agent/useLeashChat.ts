import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import type { MeshWallet } from "@meshsdk/core";
import type { LeashContext, LeashFailure, WalletState } from "leash-off-chain";
import type { DeploymentRecord } from "../leash/deployment";
import { executeLeashTool } from "./executeLeashTool";
import type { useApprovalQueue } from "./useApprovalQueue";

export function useLeashChat(ctx: {
  leashCtx: LeashContext;
  record: DeploymentRecord;
  wallet: WalletState | null;
  agentWallet: MeshWallet;
  agentKeyHash: string;
  agentAddress: string;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange?: () => void;
  onClauseTriggered?: (clause: LeashFailure) => void;
  approvals: ReturnType<typeof useApprovalQueue>;
}) {
  const chat = useChat({
    transport: new DefaultChatTransport({ api: "/api/chat" }),
    sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithToolCalls,
    onToolCall: async ({ toolCall }) => {
      const result = await executeLeashTool(
        {
          toolName: toolCall.toolName,
          toolCallId: toolCall.toolCallId,
          input: toolCall.input,
        },
        {
          leashCtx: ctx.leashCtx,
          record: ctx.record,
          wallet: ctx.wallet,
          agentWallet: ctx.agentWallet,
          agentKeyHash: ctx.agentKeyHash,
          agentAddress: ctx.agentAddress,
          onWalletChange: ctx.onWalletChange,
          onApprovalNeeded: (req) => ctx.approvals.request(req),
          onHistoryChange: ctx.onHistoryChange,
          onClauseTriggered: ctx.onClauseTriggered,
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
