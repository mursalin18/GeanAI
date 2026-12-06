import { useCallback, useEffect, useState } from 'react';
import { Menu, PanelLeftOpen, Plus } from 'lucide-react';
import type {
  ChatMessage,
  ChatSummary,
  FileAttachment,
  ToastItem,
  VoiceName,
  WorkspaceMode,
} from './types';
import {
  fetchChat,
  fetchChats,
  removeAllChats,
  removeChat,
  updateChat,
} from './lib/api';
import { Sidebar, WORKSPACE_ITEMS } from './components/Sidebar';
import { ChatWorkspace } from './components/ChatWorkspace';
import { VoiceWorkspace } from './components/VoiceWorkspace';
import { ImageWorkspace } from './components/ImageWorkspace';
import { TranslateWorkspace } from './components/TranslateWorkspace';
import { StudyWorkspace } from './components/StudyWorkspace';
import { ToastStack } from './components/Toast';
import { ConfirmModal } from './components/ConfirmModal';
import { BrandMark } from './components/BrandMark';

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [activeMode, setActiveMode] = useState<WorkspaceMode>('chat');
  const [studyTutorChatActive, setStudyTutorChatActive] = useState(false);

  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [activeChatTitle, setActiveChatTitle] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingChat, setLoadingChat] = useState(false);

  const [voiceName, setVoiceName] = useState<VoiceName>('Kore');
  const [pendingAttachment, setPendingAttachment] =
    useState<FileAttachment | null>(null);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback(
    (message: string, tone: 'info' | 'success' | 'error' = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    [],
  );

  const refreshHistory = useCallback(async (queryOverride?: string) => {
    try {
      const list = await fetchChats(queryOverride ?? searchQuery);
      setChats(list);
    } catch {
      // Non-fatal on silent refresh
    }
  }, [searchQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void refreshHistory(searchQuery);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery, refreshHistory]);

  const handleNewChat = useCallback((mode: WorkspaceMode = 'chat') => {
    setActiveChatId(null);
    setActiveChatTitle('');
    setMessages([]);
    setActiveMode(mode);
    setStudyTutorChatActive(false);
  }, []);

  const handleSelectMode = useCallback((mode: WorkspaceMode) => {
    setActiveMode(mode);
    setStudyTutorChatActive(false);
    if (mode === 'chat' || mode === 'code' || mode === 'voice') {
      // Keep current thread only if it belongs to this mode; otherwise start clean
      setActiveChatId((prevId) => {
        if (!prevId) return null;
        return prevId;
      });
    }
  }, []);

  const handleSelectChat = useCallback(
    async (summary: ChatSummary) => {
      setLoadingChat(true);
      try {
        const full = await fetchChat(summary.id);
        setActiveChatId(full.id);
        setActiveChatTitle(full.title);
        setMessages(full.messages);
        if (full.mode === 'study') {
          setActiveMode('study');
          setStudyTutorChatActive(true);
        } else if (full.mode === 'code' || full.mode === 'voice') {
          setActiveMode(full.mode);
          setStudyTutorChatActive(false);
        } else {
          setActiveMode('chat');
          setStudyTutorChatActive(false);
        }
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Unable to load conversation.',
          'error',
        );
      } finally {
        setLoadingChat(false);
      }
    },
    [notify],
  );

  const handleRenameChat = useCallback(
    async (id: string, title: string) => {
      try {
        const updated = await updateChat(id, { title });
        setChats((prev) => prev.map((c) => (c.id === id ? updated : c)));
        if (activeChatId === id) setActiveChatTitle(updated.title);
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Could not rename conversation.',
          'error',
        );
      }
    },
    [activeChatId, notify],
  );

  const handleTogglePinChat = useCallback(
    async (id: string, pinned: boolean) => {
      try {
        await updateChat(id, { pinned });
        await refreshHistory();
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Could not update pin state.',
          'error',
        );
      }
    },
    [notify, refreshHistory],
  );

  const handleDeleteChat = useCallback(
    async (id: string) => {
      try {
        await removeChat(id);
        setChats((prev) => prev.filter((c) => c.id !== id));
        if (activeChatId === id) {
          setActiveChatId(null);
          setActiveChatTitle('');
          setMessages([]);
        }
        notify('Conversation deleted.', 'info');
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Could not delete conversation.',
          'error',
        );
      }
    },
    [activeChatId, notify],
  );

  const handleClearAll = useCallback(
    async (keepPinned: boolean) => {
      setClearModalOpen(false);
      try {
        const removed = await removeAllChats(keepPinned);
        await refreshHistory();
        if (!keepPinned) {
          setActiveChatId(null);
          setActiveChatTitle('');
          setMessages([]);
        }
        notify(
          removed === 0
            ? 'No conversations to clear.'
            : `Cleared ${removed} ${removed === 1 ? 'conversation' : 'conversations'}.`,
          'info',
        );
      } catch (err) {
        notify(
          err instanceof Error ? err.message : 'Could not clear history.',
          'error',
        );
      }
    },
    [notify, refreshHistory],
  );

  const handleExportHistory = useCallback(async () => {
    try {
      const fullSessions = await Promise.all(
        chats.slice(0, 50).map((c) => fetchChat(c.id)),
      );
      const blob = new Blob([JSON.stringify(fullSessions, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `geanai-history-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      notify('Chat history exported as JSON.', 'success');
    } catch {
      notify('Unable to export chat history.', 'error');
    }
  }, [chats, notify]);

  const handleChatResolved = useCallback((id: string, title?: string) => {
    setActiveChatId(id);
    if (title) setActiveChatTitle(title);
  }, []);

  const activeToolLabel =
    WORKSPACE_ITEMS.find((i) => i.mode === activeMode)?.label ?? 'AI Chat';

  const isChatLike =
    activeMode === 'chat' ||
    activeMode === 'code' ||
    (activeMode === 'study' && studyTutorChatActive);

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#07090F] text-slate-100">
      <Sidebar
        open={sidebarOpen}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleDesktop={() => setSidebarOpen((v) => !v)}
        activeMode={activeMode}
        onSelectMode={(mode) => {
          if (
            (mode === 'chat' || mode === 'code' || mode === 'voice') &&
            activeMode !== mode
          ) {
            handleNewChat(mode);
          } else {
            handleSelectMode(mode);
          }
        }}
        chats={chats}
        activeChatId={activeChatId}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onNewChat={handleNewChat}
        onSelectChat={(chat) => void handleSelectChat(chat)}
        onRenameChat={handleRenameChat}
        onTogglePinChat={handleTogglePinChat}
        onDeleteChat={handleDeleteChat}
        onRequestClearAll={() => setClearModalOpen(true)}
        onExportHistory={() => void handleExportHistory()}
      />

      <div className="flex flex-1 flex-col min-w-0 min-h-0">
        {/* Clean single-row Top Bar (compact for mobile <= 15% sticky budget) */}
        <header className="h-14 shrink-0 flex items-center justify-between gap-4 px-3 sm:px-5 border-b border-slate-800/75 bg-[#07090F]/90 backdrop-blur-md pt-safe">
          <div className="flex items-center gap-2.5 min-w-0">
            {/* Mobile drawer toggle (>=44px touch target) */}
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="flex lg:hidden h-11 w-11 -ml-1.5 items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800/70 transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            {/* Desktop reopen toggle when collapsed */}
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-label="Expand sidebar"
                className="hidden lg:flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/70 transition-colors shrink-0 cursor-pointer"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            )}

            {/* Compact brand mark when sidebar is hidden */}
            {!sidebarOpen && (
              <div className="hidden lg:flex items-center gap-2 shrink-0 pr-1">
                <BrandMark size={24} />
                <span className="font-display font-semibold text-white text-[15px] whitespace-nowrap">
                  GeanAI
                </span>
                <span aria-hidden="true" className="text-slate-600">
                  /
                </span>
              </div>
            )}

            <div className="flex items-center gap-2 min-w-0 text-sm">
              <span className="font-medium text-white whitespace-nowrap shrink-0">
                {activeMode === 'study' && studyTutorChatActive
                  ? 'Study Tutor'
                  : activeToolLabel}
              </span>
              {activeChatTitle && (isChatLike || activeMode === 'voice') && (
                <>
                  <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
                    /
                  </span>
                  <span className="hidden sm:inline text-slate-400 truncate max-w-[320px]">
                    {activeChatTitle}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeMode === 'study' && studyTutorChatActive ? (
              <button
                type="button"
                onClick={() => setStudyTutorChatActive(false)}
                className="h-9 px-3.5 rounded-lg border border-slate-700/80 text-xs font-medium text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Back to Study Kit
              </button>
            ) : (
              <button
                type="button"
                onClick={() =>
                  handleNewChat(
                    activeMode === 'code' || activeMode === 'voice'
                      ? activeMode
                      : 'chat',
                  )
                }
                aria-label="Start new chat"
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#121829] border border-slate-700/70 text-xs font-medium text-slate-100 hover:bg-[#19223A] hover:border-indigo-500/45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-400" />
                <span>New chat</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Active Workspace */}
        <main className="flex flex-1 flex-col min-h-0 overflow-hidden">
          {loadingChat ? (
            <div className="flex flex-1 items-center justify-center text-sm text-slate-400">
              Loading conversation…
            </div>
          ) : isChatLike ? (
            <ChatWorkspace
              mode={
                activeMode === 'code'
                  ? 'code'
                  : activeMode === 'study'
                    ? 'study'
                    : 'chat'
              }
              chatId={activeChatId}
              messages={messages}
              onMessagesChange={setMessages}
              onChatResolved={handleChatResolved}
              onRefreshHistory={refreshHistory}
              onSwitchMode={(m) => {
                if (m === 'code' || m === 'voice') handleNewChat(m);
                else handleSelectMode(m);
              }}
              onNotify={notify}
              initialAttachment={pendingAttachment}
              onConsumeInitialAttachment={() => setPendingAttachment(null)}
              initialPrompt={pendingPrompt}
              onConsumeInitialPrompt={() => setPendingPrompt(null)}
              voiceName={voiceName}
            />
          ) : activeMode === 'voice' ? (
            <VoiceWorkspace
              chatId={activeChatId}
              messages={messages}
              onMessagesChange={setMessages}
              onChatResolved={handleChatResolved}
              onRefreshHistory={refreshHistory}
              voiceName={voiceName}
              onVoiceNameChange={setVoiceName}
              onNotify={notify}
            />
          ) : activeMode === 'image' ? (
            <ImageWorkspace
              onNotify={notify}
              onSendToChat={(attachment, prompt) => {
                setActiveChatId(null);
                setActiveChatTitle('');
                setMessages([]);
                setPendingAttachment(attachment);
                setPendingPrompt(prompt);
                setActiveMode('chat');
              }}
            />
          ) : activeMode === 'translate' ? (
            <TranslateWorkspace voiceName={voiceName} onNotify={notify} />
          ) : (
            <StudyWorkspace
              onNotify={notify}
              onAskTutor={(prompt) => {
                setActiveChatId(null);
                setActiveChatTitle('');
                setMessages([]);
                setPendingPrompt(prompt);
                setStudyTutorChatActive(true);
              }}
            />
          )}
        </main>
      </div>

      <ConfirmModal
        open={clearModalOpen}
        title="Clear chat history"
        description="Choose whether to permanently remove every saved conversation or keep your pinned threads."
        confirmLabel="Clear all"
        secondaryLabel="Keep pinned"
        onConfirm={() => void handleClearAll(false)}
        onSecondary={() => void handleClearAll(true)}
        onCancel={() => setClearModalOpen(false)}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) =>
          setToasts((prev) => prev.filter((item) => item.id !== id))
        }
      />
    </div>
  );
}

export default App;
