import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithToolCalls } from "ai";
import type { MeshWallet } from "@meshsdk/core";
import type { LeashDeployment, RejectionClause, WalletState } from "../leash";
import { executeLeashTool } from "./executeLeashTool";
import type { useApprovalQueue } from "./useApprovalQueue";

export function useLeashChat(ctx: {
  deployment: LeashDeployment;
  wallet: WalletState | null;
  agentWallet: MeshWallet;
  agentAddress: string;
  onWalletChange: (wallet: WalletState) => void;
  onHistoryChange?: () => void;
  onClauseTriggered?: (clause: RejectionClause) => void;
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
          deployment: ctx.deployment,
          wallet: ctx.wallet,
          agentWallet: ctx.agentWallet,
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
