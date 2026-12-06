import { useState } from 'react';
import {
  BookOpen,
  Check,
  Code2,
  Download,
  Image as ImageIcon,
  Languages,
  MessageSquare,
  Mic,
  PanelLeftClose,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSummary, WorkspaceMode } from '../types';
import { formatShortDate, groupChatsByDate } from '../lib/api';
import { BrandMark } from './BrandMark';

interface SidebarProps {
  open: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onToggleDesktop: () => void;
  activeMode: WorkspaceMode;
  onSelectMode: (mode: WorkspaceMode) => void;
  chats: ChatSummary[];
  activeChatId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onNewChat: (mode?: WorkspaceMode) => void;
  onSelectChat: (chat: ChatSummary) => void;
  onRenameChat: (id: string, title: string) => Promise<void>;
  onTogglePinChat: (id: string, pinned: boolean) => Promise<void>;
  onDeleteChat: (id: string) => Promise<void>;
  onRequestClearAll: () => void;
  onExportHistory: () => void;
}

export const WORKSPACE_ITEMS: Array<{
  mode: WorkspaceMode;
  label: string;
  shortLabel: string;
  icon: typeof MessageSquare;
}> = [
  { mode: 'chat', label: 'AI Chat', shortLabel: 'Chat', icon: MessageSquare },
  { mode: 'voice', label: 'Voice Assistant', shortLabel: 'Voice', icon: Mic },
  { mode: 'image', label: 'Image Studio', shortLabel: 'Images', icon: ImageIcon },
  { mode: 'code', label: 'Coding Assistant', shortLabel: 'Code', icon: Code2 },
  { mode: 'translate', label: 'Translation', shortLabel: 'Translate', icon: Languages },
  { mode: 'study', label: 'Study Assistant', shortLabel: 'Study', icon: BookOpen },
];

function modeLabel(mode: WorkspaceMode): string {
  return WORKSPACE_ITEMS.find((i) => i.mode === mode)?.shortLabel ?? 'Chat';
}

export function Sidebar({
  open,
  mobileOpen,
  onCloseMobile,
  onToggleDesktop,
  activeMode,
  onSelectMode,
  chats,
  activeChatId,
  searchQuery,
  onSearchChange,
  onNewChat,
  onSelectChat,
  onRenameChat,
  onTogglePinChat,
  onDeleteChat,
  onRequestClearAll,
  onExportHistory,
}: SidebarProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');

  const groups = groupChatsByDate(chats);

  const startEditing = (chat: ChatSummary) => {
    setEditingId(chat.id);
    setEditValue(chat.title);
  };

  const commitEdit = async (id: string) => {
    const trimmed = editValue.trim();
    setEditingId(null);
    if (trimmed) {
      await onRenameChat(id, trimmed);
    }
  };

  const railContent = (
    <div className="flex h-full flex-col bg-[#080B13] border-r border-slate-800/80 text-slate-200 pt-safe">
      {/* Top brand & collapse control */}
      <div className="flex items-center justify-between gap-2 px-4 h-14 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat('chat');
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 text-left group whitespace-nowrap shrink-0"
        >
          <BrandMark size={28} className="shrink-0" />
          <span className="font-display text-[17px] font-semibold tracking-tight text-white">
            GeanAI
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            if (mobileOpen) {
              onCloseMobile();
            } else {
              onToggleDesktop();
            }
          }}
          aria-label="Collapse sidebar"
          className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
        >
          {mobileOpen ? (
            <X className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Primary New Chat CTA */}
      <div className="px-3 pb-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat(
              activeMode === 'code' || activeMode === 'study' || activeMode === 'voice'
                ? activeMode
                : 'chat',
            );
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 h-10 px-4 rounded-xl text-sm font-medium text-white gean-gradient gean-gradient-hover transition-all shadow-sm shadow-indigo-950/60 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>New chat</span>
        </button>
      </div>

      {/* All-in-One Workspace Tools */}
      <nav aria-label="AI workspace tools" className="px-3 pb-3 space-y-0.5 shrink-0">
        {WORKSPACE_ITEMS.map(({ mode, label, icon: Icon }) => {
          const isActive = activeMode === mode;
          return (
            <button
              key={mode}
              type="button"
              onClick={() => {
                onSelectMode(mode);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-[#151C2F] text-white font-medium'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  isActive ? 'text-indigo-400' : 'text-slate-400'
                }`}
              />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="mx-3 border-t border-slate-800/80" />

      {/* History search */}
      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search history"
            aria-label="Search chat history"
            className="w-full h-9 pl-8.5 pr-8 rounded-lg bg-[#0F1422] border border-slate-800/90 text-xs text-slate-100 placeholder:text-slate-500 focus:border-indigo-500/60 focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Chat History */}
      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-4">
        {groups.length === 0 ? (
          <div className="px-3 py-8 text-center">
            <p className="text-xs text-slate-500 leading-relaxed">
              {searchQuery
                ? 'No conversations match your search.'
                : 'Your conversations will be saved here automatically.'}
            </p>
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.label}>
              <div className="px-3 pb-1.5 text-[11px] font-medium text-slate-500">
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((chat) => {
                  const selected =
                    chat.id === activeChatId &&
                    (activeMode === 'chat' ||
                      activeMode === 'code' ||
                      activeMode === 'voice' ||
                      activeMode === 'study');
                  const isEditing = editingId === chat.id;

                  return (
                    <div
                      key={chat.id}
                      className={`group relative flex items-center rounded-lg transition-colors ${
                        selected
                          ? 'bg-[#161E33] text-white'
                          : 'text-slate-300 hover:bg-slate-800/50 hover:text-white'
                      }`}
                    >
                      {isEditing ? (
                        <form
                          className="flex flex-1 items-center gap-1 px-2 py-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void commitEdit(chat.id);
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            className="flex-1 min-w-0 bg-[#0A0E19] border border-indigo-500/70 rounded px-2 py-1 text-xs text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="Save title"
                            className="p-1 text-emerald-400 hover:text-emerald-300"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectChat(chat);
                              onCloseMobile();
                            }}
                            className="flex-1 min-w-0 text-left px-3 py-2 cursor-pointer"
                          >
                            <div className="text-[13px] truncate leading-snug pr-12">
                              {chat.title}
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 tabular-nums">
                              <span>{modeLabel(chat.mode)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatShortDate(chat.updatedAt)}</span>
                            </div>
                          </button>
                          <div className="absolute right-1.5 flex items-center gap-0.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-within:opacity-100 transition-opacity bg-[#161E33]/90 md:bg-transparent rounded-md">
                            <button
                              type="button"
                              onClick={() =>
                                void onTogglePinChat(chat.id, !chat.pinned)
                              }
                              aria-label={
                                chat.pinned
                                  ? 'Unpin conversation'
                                  : 'Pin conversation'
                              }
                              className="p-1.5 rounded text-slate-400 hover:text-indigo-300 hover:bg-slate-800/80 transition-colors"
                            >
                              {chat.pinned ? (
                                <PinOff className="w-3.5 h-3.5" />
                              ) : (
                                <Pin className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditing(chat)}
                              aria-label="Rename conversation"
                              className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800/80 transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteChat(chat.id)}
                              aria-label="Delete conversation"
                              className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-slate-800/80 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Clean quiet footer actions */}
      <div className="px-3 py-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-400 pb-safe shrink-0">
        <button
          type="button"
          onClick={onExportHistory}
          disabled={chats.length === 0}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800/70 hover:text-slate-100 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
        <button
          type="button"
          onClick={onRequestClearAll}
          disabled={chats.length === 0}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-slate-800/70 hover:text-rose-300 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Clear all</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop rail */}
      <aside
        className={`hidden lg:block shrink-0 transition-[width] duration-200 ease-out overflow-hidden ${
          open ? 'w-[272px]' : 'w-0'
        }`}
        aria-hidden={!open}
      >
        <div className="w-[272px] h-full">{railContent}</div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation sidebar"
        >
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 w-[min(86vw,300px)] h-full shadow-2xl">
            {railContent}
          </div>
        </div>
      )}
    </>
  );
}
