"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/lib/api/client";
import { Conversation, Message, Citation } from "@/types/chat";
import { useChatStore } from "@/lib/stores/useChatStore";
import { ConversationSidebar } from "./ConversationSidebar";
import { MessageThread } from "./MessageThread";
import { Composer } from "./Composer";
import { EvidencePanel } from "@/components/evidence/EvidencePanel";
import { AlreadyPaidModal } from "./AlreadyPaidModal";
import { SecurityInsights } from "./SecurityInsights";
import { 
  PanelRightClose, 
  PanelRightOpen, 
  Menu
} from "lucide-react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/auth/AuthGuard";
import { VoiceSettingsPopover } from "./VoiceSettingsPopover";
import { useTextToSpeech } from "@/lib/speech/useTextToSpeech";
import { useSpeechStore } from "@/lib/stores/useSpeechStore";
import { useAuth } from "@/lib/hooks/useAuth";

interface ChatWorkspaceProps {
  initialConversationId?: string;
}

// Some mobile keyboards resize only the visual viewport. Leave pinch zoom alone.
function trackChatHeight(shell: HTMLDivElement | null) {
  const viewport = window.visualViewport;
  if (!shell || !viewport) return;

  const resize = () => {
    if (viewport.scale === 1 && viewport.height < document.documentElement.clientHeight - 1) {
      shell.style.setProperty("--chat-height", `${viewport.height}px`);
    } else {
      shell.style.removeProperty("--chat-height");
    }
  };
  resize();
  viewport.addEventListener("resize", resize);
  return () => viewport.removeEventListener("resize", resize);
}

export function ChatWorkspace({ initialConversationId }: ChatWorkspaceProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const {
    activeConversationId,
    setActiveConversationId,
    activeEvidence,
    setActiveEvidence,
    isStreaming,
    setStreaming,
    setStreamingStatus,
    appendStreamingToken,
    addStreamingCitation,
    resetStreaming,
    setAbortController,
    setStreamError,
    isEvidencePanelOpen,
    toggleEvidencePanel,
    toggleSidebar,
    setStreamingSecurityEvidence,
    streamingSecurityEvidence,
    streamingCitations,
    isAlreadyPaidModalOpen,
    openAlreadyPaidModal,
    closeAlreadyPaidModal,
    setPrefilledQuestion
  } = useChatStore();

  const { stop: ttsStop } = useTextToSpeech();

  const [currentMessages, setCurrentMessages] = useState<Message[]>([]);
  const [activeSecurityEvidence, setActiveSecurityEvidence] = useState<string[]>([]);
  const [activeTrustedResources, setActiveTrustedResources] = useState<Citation[]>([]);

  // Fetch all conversations for current user
  const { data: conversations = [], isLoading: isConvsLoading } = useQuery({
    queryKey: ["conversations", user?.id],
    queryFn: () => apiClient.getConversations()
  });

  const currentConvId = activeConversationId || initialConversationId;

  // Fetch or hydrate active conversation for current user
  const { data: activeConv, isLoading: isConvLoading } = useQuery({
    queryKey: ["conversation", currentConvId, user?.id],
    queryFn: () => (currentConvId ? apiClient.getConversation(currentConvId) : null),
    enabled: Boolean(currentConvId)
  });

  // Synchronize state when switching conversations via navigation
  useEffect(() => {
    if (initialConversationId) {
      setActiveConversationId(initialConversationId);
    } else {
      setActiveConversationId(null);
      setActiveEvidence(null);
      setCurrentMessages([]);
    }
  }, [initialConversationId, setActiveConversationId, setActiveEvidence]);

  // Collapse sidebar and evidence panel on smaller screens by default
  useEffect(() => {
    if (typeof window !== "undefined") {
      if (window.innerWidth < 768) {
        toggleSidebar(false);
      }
      if (window.innerWidth < 1024) {
        toggleEvidencePanel(false);
      }
    }
  }, [toggleSidebar, toggleEvidencePanel]);

  // Sync loaded conversation messages when hydrating or switching
  useEffect(() => {
    if (activeConv && activeConv.id === currentConvId) {
      setActiveEvidence(activeConv.evidence, activeConv.evidence?.extractedContext);
      if (activeConv.messages && activeConv.messages.length > 0 && !isStreaming) {
        setCurrentMessages(activeConv.messages);
      }
    }
  }, [activeConv, currentConvId, isStreaming, setActiveEvidence]);

  // Synchronize live streaming evidence and citations into security insights
  useEffect(() => {
    if (streamingSecurityEvidence.length > 0) {
      setActiveSecurityEvidence(streamingSecurityEvidence);
    }
    if (streamingCitations.length > 0) {
      setActiveTrustedResources((prev) => {
        const merged = [...prev];
        for (const c of streamingCitations) {
          if (!merged.some((m) => m.id === c.id || m.title === c.title)) {
            merged.push(c);
          }
        }
        return merged;
      });
    }
  }, [streamingSecurityEvidence, streamingCitations]);

  // Synchronize persistent security insights from conversation messages
  useEffect(() => {
    if (currentMessages.length === 0) {
      setActiveSecurityEvidence([]);
      setActiveTrustedResources([]);
      return;
    }

    // Extract the latest non-empty security evidence indicators from assistant messages
    const latestEvidenceMsg = [...currentMessages]
      .reverse()
      .find((m) => m.role === "assistant" && m.securityEvidence && m.securityEvidence.length > 0);

    if (latestEvidenceMsg?.securityEvidence && latestEvidenceMsg.securityEvidence.length > 0) {
      setActiveSecurityEvidence(latestEvidenceMsg.securityEvidence);
    }

    // Accumulate all unique citations across assistant messages in this conversation
    const allCitations: Citation[] = [];
    for (const m of currentMessages) {
      if (m.role === "assistant" && m.citations && m.citations.length > 0) {
        for (const c of m.citations) {
          if (!allCitations.some((existing) => existing.id === c.id || existing.title === c.title)) {
            allCitations.push(c);
          }
        }
      }
    }
    if (allCitations.length > 0) {
      setActiveTrustedResources(allCitations);
    }
  }, [currentMessages]);

  // Handle selecting past conversation
  const handleSelectConversation = (id: string) => {
    ttsStop();
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      toggleSidebar(false);
    }
    router.push(`/chat/${id}`);
  };

  // Handle new chat
  const handleNewChat = () => {
    ttsStop();
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      toggleSidebar(false);
    }
    setActiveConversationId(null);
    setActiveEvidence(null);
    setCurrentMessages([]);
    setActiveSecurityEvidence([]);
    setActiveTrustedResources([]);
    resetStreaming();
    router.push("/chat");
  };

  // Handle deleting conversation
  const handleDeleteConversation = async (id: string) => {
    await apiClient.deleteConversation(id);
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
    if (activeConversationId === id) {
      handleNewChat();
    }
  };

  // Handle sending a message and streaming the 3-section answer
  const handleSendMessage = async (question: string) => {
    if (!question.trim() || isStreaming) return;
    ttsStop();

    let convId = activeConversationId;

    // Create user message object
    const userMsg: Message = {
      id: `msg-user-${Date.now()}`,
      conversationId: convId || "new",
      role: "user",
      content: question,
      createdAt: new Date().toISOString()
    };

    setCurrentMessages((prev) => [...prev, userMsg]);

    // If no conversation exists yet, create one
    if (!convId) {
      try {
        const createRes = await apiClient.createConversation({
          evidenceId: activeEvidence?.id || `ev-auto-${Date.now()}`,
          evidencePayload: activeEvidence || {
            id: `ev-auto-${Date.now()}`,
            type: "message",
            title: question.slice(0, 32),
            rawText: question,
            createdAt: new Date().toISOString()
          },
          title: question.slice(0, 32)
        });
        convId = createRes.conversationId;
        userMsg.conversationId = convId;
        setActiveConversationId(convId);
        queryClient.invalidateQueries({ queryKey: ["conversations"] });
        window.history.replaceState(null, "", `/chat/${convId}`);
      } catch (err: any) {
        setStreamError(err.message || "Failed to initialize conversation.");
        return;
      }
    } else {
      userMsg.conversationId = convId;
    }

    // Persist the user's submitted message before starting AI streaming
    try {
      const persistRes = await apiClient.appendUserMessage(convId, userMsg);
      if (!persistRes.persistedToServer && persistRes.error) {
        console.warn("[Paylume Chat] User message saved locally; server sync deferred:", persistRes.error);
      }
    } catch (persistErr) {
      console.warn("[Paylume Chat] Error appending user message:", persistErr);
    }

    // Set up SSE streaming
    resetStreaming();
    setStreamError(null);
    setStreaming(true);
    setStreamingStatus({ step: "extracting", message: "Initiating evidence analysis pipeline..." });

    const abortController = new AbortController();
    setAbortController(abortController);

    let accumulatedContent = "";
    const accumulatedCitations: Citation[] = [];
    let accumulatedEvidence: string[] = [];

    try {
      await apiClient.streamMessage(
        convId,
        question,
        (event) => {
          if (event.type === "status") {
            setStreamingStatus(event.data);
          } else if (event.type === "token") {
            accumulatedContent += event.data.delta;
            appendStreamingToken(event.data.delta, event.data.section);
          } else if (event.type === "citation") {
            accumulatedCitations.push(event.data);
            addStreamingCitation(event.data);
          } else if (event.type === "evidence") {
            accumulatedEvidence = event.data;
            setStreamingSecurityEvidence(event.data);
          } else if (event.type === "done") {
            // Construct or receive finalized assistant message
            const asstMsg: Message = event.data.message || {
              id: event.data.messageId || `msg-bot-${Date.now()}`,
              conversationId: convId,
              role: "assistant",
              content: accumulatedContent,
              citations: accumulatedCitations,
              securityEvidence: accumulatedEvidence,
              createdAt: new Date().toISOString()
            };

            // IMMEDIATELY commit assistant message to current chat's React state
            setCurrentMessages((prev) => {
              if (prev.some((m) => m.id === asstMsg.id)) return prev;
              return [...prev, asstMsg];
            });

            // Sync conversation lists in background
            queryClient.invalidateQueries({ queryKey: ["conversation", convId] });
            queryClient.invalidateQueries({ queryKey: ["conversations"] });

            // Turn off streaming AFTER the assistant message has been committed to UI state
            resetStreaming();
          } else if (event.type === "error") {
            setStreamError(event.data.message);
            setStreaming(false);
          }
        },
        abortController.signal
      );
    } catch (err: any) {
      const isAbort = err.name === "AbortError";
      if (!isAbort) {
        setStreamError(err.message || "Connection to stream interrupted.");
      }
      setStreaming(false);

      // On network failure, server error, or abort, retain the user's question and any partial assistant response
      if (accumulatedContent.trim()) {
        const partialMsg: Message = {
          id: `msg-bot-${Date.now()}`,
          conversationId: convId,
          role: "assistant",
          content: isAbort ? `${accumulatedContent} [Stopped]` : `${accumulatedContent} [Interrupted]`,
          citations: accumulatedCitations,
          securityEvidence: accumulatedEvidence,
          createdAt: new Date().toISOString()
        };

        setCurrentMessages((prev) => {
          if (prev.some((m) => m.id === partialMsg.id)) return prev;
          return [...prev, partialMsg];
        });

        await apiClient.appendAssistantMessage(convId, partialMsg).catch((e) => {
          console.warn("[Paylume Chat] Could not persist partial assistant message:", e);
        });

        queryClient.invalidateQueries({ queryKey: ["conversation", convId] });
        queryClient.invalidateQueries({ queryKey: ["conversations"] });
      }
    }
  };

  return (
    <AuthGuard>
      <div ref={trackChatHeight} className="chat-shell flex h-[100dvh] max-h-[var(--chat-height,100dvh)] w-full bg-[#060b08] text-zinc-100 overflow-hidden select-none relative">
        {/* 1. LEFT REGION: Collapsible Conversation Sidebar */}
        <ConversationSidebar
          conversations={conversations}
          activeId={activeConversationId}
          onSelectConversation={handleSelectConversation}
          onNewChat={handleNewChat}
          onDeleteConversation={handleDeleteConversation}
        />

        {/* 2. CENTER REGION: Header, Message Thread & Composer */}
        <main className="@container/chat flex-1 flex flex-col h-full min-w-0 bg-[#060b08] relative">
          {/* Workspace Top Header */}
          <header className="h-14 px-3 sm:px-6 border-b border-emerald-500/15 flex items-center justify-between bg-[#08120b]/80 backdrop-blur-xl z-10 has-[.voice-menu]:z-[25] flex-shrink-0 gap-2">
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              <button
                onClick={() => toggleSidebar()}
                className="chat-touch p-1.5 rounded-xl text-zinc-400 hover:text-emerald-300 hover:bg-emerald-950/40 md:hidden shrink-0 touch-manipulation"
                title="Open menu"
                aria-label="Open conversation menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-sm font-semibold text-emerald-100 truncate max-w-[130px] xs:max-w-[170px] sm:max-w-xs md:max-w-md">
                  {activeConv?.title || (activeEvidence ? activeEvidence.title : "New Payment Investigation")}
                </span>
                <span className="hidden md:inline-flex text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/25 shrink-0">
                  Non-Evaluative RAG
                </span>
              </div>
            </div>

            {/* Right toolbar: Voice Settings & Evidence Panel Toggle */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <VoiceSettingsPopover />

              <button
                onClick={() => toggleEvidencePanel()}
                className="chat-touch flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full bg-emerald-950/60 border border-emerald-500/25 text-emerald-300 hover:bg-emerald-900/60 text-xs font-medium transition-colors shrink-0 touch-manipulation"
                title={isEvidencePanelOpen ? "Hide Evidence Panel" : "Show Evidence Panel"}
                aria-label={isEvidencePanelOpen ? "Hide Evidence Panel" : "Show Evidence Panel"}
              >
                {isEvidencePanelOpen ? (
                  <>
                    <PanelRightClose className="h-3.5 w-3.5" />
                    <span className="hidden sm:@min-[30rem]/chat:inline">Hide Evidence</span>
                  </>
                ) : (
                  <>
                    <PanelRightOpen className="h-3.5 w-3.5" />
                    <span className="hidden sm:@min-[30rem]/chat:inline">Inspect Evidence</span>
                  </>
                )}
              </button>
            </div>
          </header>

          {/* Message Thread */}
          <div className="min-h-12 flex-1 overflow-hidden relative">
            <MessageThread
              messages={currentMessages}
              isLoading={isConvLoading}
              onRetryStream={() => {
                const lastUserMsg = [...currentMessages].reverse().find((m) => m.role === "user");
                if (lastUserMsg?.content) {
                  handleSendMessage(lastUserMsg.content);
                }
              }}
            />
          </div>

          {/* Persistent Collapsible Security Insights Area */}
          <SecurityInsights
            indicators={activeSecurityEvidence}
            resources={activeTrustedResources}
            onOpenAlreadyPaid={openAlreadyPaidModal}
          />

          {/* Composer (Persistent at bottom) with safe-area spacing */}
          <div data-tooltip-boundary className="p-3 sm:p-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] border-t border-emerald-500/15 bg-gradient-to-t from-[#060b08] via-[#060b08]/90 to-transparent min-h-0 overflow-y-auto overscroll-contain">
            <Composer onSendMessage={handleSendMessage} />
          </div>
        </main>

        {/* 3. RIGHT REGION: Evidence Panel */}
        <EvidencePanel />

        {/* 4. Post-Payment Emergency Assistance Modal */}
        <AlreadyPaidModal
          isOpen={isAlreadyPaidModalOpen}
          onClose={() => closeAlreadyPaidModal()}
          onSelectFlow={(question, autoSend) => {
            if (autoSend) {
              handleSendMessage(question);
            } else {
              setPrefilledQuestion(question);
            }
          }}
        />
      </div>
    </AuthGuard>
  );
}
