"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  CheckCheck,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Reply,
  Search,
  Send,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  compressImageToLimit,
  deleteFromCloudinary,
  uploadToCloudinary,
} from "@/lib/cloudinary-client";
import type { ChatMessage, ChatReaction, Profile } from "@/lib/types";

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🔥", "🎉", "🚗"];
const MAX_VIDEO_BYTES = 25 * 1024 * 1024;

interface ChatTabProps {
  currentUser: Profile;
  profiles: Profile[];
  messages: ChatMessage[];
  reactions: ChatReaction[];
  onRefresh: () => void;
}

export function ChatTab({
  currentUser,
  profiles,
  messages,
  reactions,
  onRefresh,
}: ChatTabProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [activeMsgMenu, setActiveMsgMenu] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState<"image" | "video" | null>(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const fileImageRef = useRef<HTMLInputElement | null>(null);
  const fileVideoRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const messagesById = useMemo(
    () => Object.fromEntries(messages.map((m) => [m.id, m])),
    [messages]
  );

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.is_pinned && !m.is_deleted),
    [messages]
  );

  const visibleMessages = useMemo(() => {
    const sorted = messages
      .slice()
      .sort(
        (a, b) =>
          new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
      );
    if (!searchQuery.trim()) return sorted;
    const q = searchQuery.toLowerCase();
    return sorted.filter(
      (m) =>
        m.body?.toLowerCase().includes(q) ||
        profilesById[m.sender_id]?.display_name.toLowerCase().includes(q)
    );
  }, [messages, searchQuery, profilesById]);

  useEffect(() => {
    const supabase = createClient();
    const room = supabase.channel("batch-group-presence", {
      config: { presence: { key: currentUser.id } },
    });

    room
      .on("presence", { event: "sync" }, () => {
        const state = room.presenceState();
        setOnlineIds(Object.keys(state));
      })
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const { userId, name, isTyping } = payload as {
          userId: string;
          name: string;
          isTyping: boolean;
        };
        if (userId === currentUser.id) return;
        setTypingUsers((prev) => {
          const next = { ...prev };
          if (isTyping) next[userId] = name;
          else delete next[userId];
          return next;
        });
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await room.track({
            user_id: currentUser.id,
            name: currentUser.display_name,
            online_at: new Date().toISOString(),
          });
        }
      });

    channelRef.current = room;
    return () => {
      supabase.removeChannel(room);
      channelRef.current = null;
    };
  }, [currentUser.id, currentUser.display_name]);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 180) {
      el.scrollTop = el.scrollHeight;
    }
  }, [visibleMessages.length]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, []);

  function broadcastTyping(isTyping: boolean) {
    channelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: {
        userId: currentUser.id,
        name: currentUser.display_name,
        isTyping,
      },
    });
  }

  function handleTextChange(val: string) {
    setText(val);
    broadcastTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => broadcastTyping(false), 2500);
  }

  function handlePickFile(
    e: React.ChangeEvent<HTMLInputElement>,
    kind: "image" | "video"
  ) {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (kind === "video" && file.size > MAX_VIDEO_BYTES) {
      setError("Video must be 25 MB or smaller for fast mobile sharing.");
      return;
    }

    setMediaFile(file);
    setMediaKind(kind);
    setMediaPreview(URL.createObjectURL(file));
  }

  function clearMedia() {
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
    setMediaFile(null);
    setMediaKind(null);
    setMediaPreview(null);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmed = text.trim();
    if (!trimmed && !mediaFile) return;

    setSending(true);
    broadcastTyping(false);

    try {
      const supabase = createClient();

      if (editingMsg) {
        const { error: upErr } = await supabase
          .from("chat_messages")
          .update({
            body: trimmed,
            edited_at: new Date().toISOString(),
          })
          .eq("id", editingMsg.id);
        if (upErr) throw upErr;
        setEditingMsg(null);
        setText("");
        onRefresh();
        return;
      }

      let mediaUrl: string | null = null;
      let mediaPublicId: string | null = null;
      let finalMediaType: "image" | "video" | null = null;

      if (mediaFile && mediaKind) {
        let uploadFile = mediaFile;
        if (mediaKind === "image") {
          uploadFile = await compressImageToLimit(mediaFile, 2 * 1024 * 1024);
        }
        const uploaded = await uploadToCloudinary(uploadFile, "chat", mediaKind);
        mediaUrl = uploaded.url;
        mediaPublicId = uploaded.publicId;
        finalMediaType = mediaKind;
      }

      const { error: insErr } = await supabase.from("chat_messages").insert({
        sender_id: currentUser.id,
        body: trimmed || null,
        media_type: finalMediaType,
        media_url: mediaUrl,
        media_public_id: mediaPublicId,
        reply_to_id: replyTo?.id || null,
      });

      if (insErr) throw insErr;

      setText("");
      setReplyTo(null);
      clearMedia();
      onRefresh();
      setTimeout(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      }, 100);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSending(false);
    }
  }

  async function toggleReaction(messageId: string, emoji: string) {
    const supabase = createClient();
    const existing = reactions.find(
      (r) =>
        r.message_id === messageId &&
        r.user_id === currentUser.id &&
        r.emoji === emoji
    );

    if (existing) {
      await supabase.from("chat_reactions").delete().eq("id", existing.id);
    } else {
      await supabase.from("chat_reactions").insert({
        message_id: messageId,
        user_id: currentUser.id,
        emoji,
      });
    }
    setActiveMsgMenu(null);
    onRefresh();
  }

  async function togglePin(msg: ChatMessage) {
    if (currentUser.role !== "admin") return;
    const supabase = createClient();
    await supabase
      .from("chat_messages")
      .update({ is_pinned: !msg.is_pinned })
      .eq("id", msg.id);
    setActiveMsgMenu(null);
    onRefresh();
  }

  async function deleteMessage(msg: ChatMessage) {
    const supabase = createClient();
    if (msg.media_public_id && msg.media_type) {
      await deleteFromCloudinary(msg.media_public_id, msg.media_type);
    }
    await supabase
      .from("chat_messages")
      .update({
        is_deleted: true,
        body: null,
        media_url: null,
        media_public_id: null,
        media_type: null,
        is_pinned: false,
      })
      .eq("id", msg.id);
    setActiveMsgMenu(null);
    onRefresh();
  }

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(dist > 220);
  }

  const typingList = Object.values(typingUsers);

  return (
    <div className="flex flex-col h-[calc(100dvh-10.5rem)] min-h-[420px] rounded-3xl overflow-hidden border border-slate-200 bg-[#efeae2] shadow-sm">
      <div className="flex items-center justify-between gap-2 bg-[#075e54] px-4 py-3 text-white shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-bold truncate">Batch Group Chat</h2>
            <span className="rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
              Group Only
            </span>
          </div>
          <p className="text-[11px] text-emerald-100/90 truncate">
            {typingList.length > 0
              ? `${typingList.slice(0, 2).join(", ")} typing...`
              : `${onlineIds.length} online • ${profiles.length} batchmates`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setSearchOpen((v) => !v);
            setSearchQuery("");
          }}
          className="rounded-full p-2 hover:bg-white/10 transition"
          aria-label="Search messages"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>

      {searchOpen && (
        <div className="bg-white px-3 py-2 border-b border-slate-200 flex items-center gap-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages or batchmate..."
            className="flex-1 text-xs text-slate-900 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {pinnedMessages.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <p className="text-xs font-medium text-amber-950 truncate">
              {pinnedMessages[pinnedMessages.length - 1].body || "Pinned media"}
            </p>
          </div>
          {currentUser.role === "admin" && (
            <button
              type="button"
              onClick={() =>
                togglePin(pinnedMessages[pinnedMessages.length - 1])
              }
              className="text-[10px] font-semibold text-amber-700 shrink-0"
            >
              Unpin
            </button>
          )}
        </div>
      )}

      <div
        ref={listRef}
        onScroll={handleScroll}
        className="relative flex-1 overflow-y-auto px-3 py-3 space-y-2"
      >
        {visibleMessages.length === 0 ? (
          <div className="flex h-full items-center justify-center">
            <div className="rounded-2xl bg-white/90 px-4 py-3 text-center text-xs text-slate-600 shadow-xs">
              No messages yet. Say hello to your batch! 👋
            </div>
          </div>
        ) : (
          visibleMessages.map((msg, idx) => {
            const isMine = msg.sender_id === currentUser.id;
            const sender = profilesById[msg.sender_id];
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const dateLabel = new Date(msg.created_at).toLocaleDateString([], {
              month: "short",
              day: "numeric",
            });
            const prevDateLabel = prev
              ? new Date(prev.created_at).toLocaleDateString([], {
                  month: "short",
                  day: "numeric",
                })
              : null;
            const showDateChip = dateLabel !== prevDateLabel;

            const replied = msg.reply_to_id
              ? messagesById[msg.reply_to_id]
              : undefined;
            const msgReactions = reactions.filter(
              (r) => r.message_id === msg.id
            );

            const groupedReactions = msgReactions.reduce<
              Record<string, { count: number; mine: boolean }>
            >((acc, r) => {
              if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false };
              acc[r.emoji].count += 1;
              if (r.user_id === currentUser.id) acc[r.emoji].mine = true;
              return acc;
            }, {});

            return (
              <div key={msg.id} className="space-y-1">
                {showDateChip && (
                  <div className="flex justify-center my-2">
                    <span className="rounded-full bg-white/85 px-3 py-0.5 text-[10px] font-semibold text-slate-600 shadow-2xs">
                      {dateLabel}
                    </span>
                  </div>
                )}

                <div
                  className={`flex items-end gap-1.5 ${
                    isMine ? "justify-end" : "justify-start"
                  }`}
                >
                  {!isMine && (
                    <div className="shrink-0 mb-1">
                      {sender?.avatar_url ? (
                        <img
                          src={sender.avatar_url}
                          alt={sender.display_name}
                          className="h-7 w-7 rounded-full object-cover border border-white shadow-2xs"
                        />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-700 text-[10px] font-bold text-white">
                          {(sender?.display_name || "U").slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="relative max-w-[80%] sm:max-w-[72%]">
                    <div
                      onClick={() =>
                        !msg.is_deleted &&
                        setActiveMsgMenu((cur) =>
                          cur === msg.id ? null : msg.id
                        )
                      }
                      className={`rounded-2xl px-3 py-2 shadow-xs cursor-pointer ${
                        isMine
                          ? "bg-[#d9fdd3] text-slate-900 rounded-br-sm"
                          : "bg-white text-slate-900 rounded-bl-sm"
                      }`}
                    >
                      {!isMine && (
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className="text-[11px] font-bold text-emerald-800">
                            {sender?.display_name || "Batchmate"}
                          </span>
                          {sender?.role === "admin" && (
                            <span className="rounded bg-amber-100 px-1 py-0.2 text-[9px] font-bold text-amber-800">
                              ADMIN
                            </span>
                          )}
                        </div>
                      )}

                      {replied && !msg.is_deleted && (
                        <div className="mb-1.5 rounded-xl border-l-4 border-emerald-600 bg-black/5 px-2.5 py-1.5 text-[11px]">
                          <p className="font-bold text-emerald-800">
                            {profilesById[replied.sender_id]?.display_name ||
                              "Batchmate"}
                          </p>
                          <p className="text-slate-600 truncate">
                            {replied.is_deleted
                              ? "Deleted message"
                              : replied.body ||
                                (replied.media_type === "video"
                                  ? "🎥 Video"
                                  : "📷 Photo")}
                          </p>
                        </div>
                      )}

                      {msg.is_deleted ? (
                        <p className="text-xs italic text-slate-500">
                          🚫 This message was deleted
                        </p>
                      ) : (
                        <>
                          {msg.media_url && msg.media_type === "image" && (
                            <img
                              src={msg.media_url}
                              alt="Chat photo"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxUrl(msg.media_url);
                              }}
                              className="mb-1.5 max-h-60 w-full rounded-xl object-cover cursor-zoom-in"
                            />
                          )}

                          {msg.media_url && msg.media_type === "video" && (
                            <video
                              src={msg.media_url}
                              controls
                              playsInline
                              preload="metadata"
                              onClick={(e) => e.stopPropagation()}
                              className="mb-1.5 max-h-60 w-full rounded-xl bg-black"
                            />
                          )}

                          {msg.body && (
                            <p className="text-[13px] leading-snug whitespace-pre-wrap break-words">
                              {msg.body}
                            </p>
                          )}
                        </>
                      )}

                      <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-slate-500">
                        {msg.is_pinned && (
                          <Pin className="h-2.5 w-2.5 text-amber-600" />
                        )}
                        {msg.edited_at && !msg.is_deleted && (
                          <span>edited</span>
                        )}
                        <span>
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {isMine &&
                          (onlineIds.length > 1 ? (
                            <CheckCheck className="h-3.5 w-3.5 text-sky-600" />
                          ) : (
                            <Check className="h-3.5 w-3.5 text-slate-400" />
                          ))}
                      </div>
                    </div>

                    {Object.keys(groupedReactions).length > 0 && (
                      <div
                        className={`mt-1 flex flex-wrap gap-1 ${
                          isMine ? "justify-end" : "justify-start"
                        }`}
                      >
                        {Object.entries(groupedReactions).map(([emoji, info]) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => toggleReaction(msg.id, emoji)}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] border shadow-2xs ${
                              info.mine
                                ? "bg-emerald-100 border-emerald-300 text-emerald-900"
                                : "bg-white border-slate-200 text-slate-700"
                            }`}
                          >
                            <span>{emoji}</span>
                            <span className="font-semibold">{info.count}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {activeMsgMenu === msg.id && !msg.is_deleted && (
                      <div
                        className={`mt-1.5 rounded-2xl bg-white border border-slate-200 p-2 shadow-xl z-20 space-y-2 ${
                          isMine ? "ml-auto" : "mr-auto"
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          {QUICK_EMOJIS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => toggleReaction(msg.id, em)}
                              className="h-7 w-7 rounded-full hover:bg-slate-100 text-base flex items-center justify-center"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 pt-1.5 text-[11px] font-semibold">
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTo(msg);
                              setEditingMsg(null);
                              setActiveMsgMenu(null);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100"
                          >
                            <Reply className="h-3 w-3" /> Reply
                          </button>
                          {isMine && msg.body && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setText(msg.body || "");
                                setReplyTo(null);
                                setActiveMsgMenu(null);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                          )}
                          {currentUser.role === "admin" && (
                            <button
                              type="button"
                              onClick={() => togglePin(msg)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-amber-700 hover:bg-amber-50"
                            >
                              {msg.is_pinned ? (
                                <>
                                  <PinOff className="h-3 w-3" /> Unpin
                                </>
                              ) : (
                                <>
                                  <Pin className="h-3 w-3" /> Pin
                                </>
                              )}
                            </button>
                          )}
                          {(isMine || currentUser.role === "admin") && (
                            <button
                              type="button"
                              onClick={() => deleteMessage(msg)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-rose-600 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3 w-3" /> Delete
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {showScrollBottom && (
          <button
            type="button"
            onClick={() => {
              if (listRef.current) {
                listRef.current.scrollTop = listRef.current.scrollHeight;
              }
            }}
            className="sticky bottom-2 ml-auto flex h-9 w-9 items-center justify-center rounded-full bg-white text-slate-700 shadow-lg border border-slate-200"
            aria-label="Jump to latest"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        )}
      </div>

      {(replyTo || editingMsg || mediaPreview || error) && (
        <div className="bg-white/95 border-t border-slate-200 px-3 py-2 space-y-2">
          {error && (
            <p className="text-[11px] font-medium text-rose-600">{error}</p>
          )}
          {replyTo && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 border-l-4 border-emerald-600 px-3 py-1.5">
              <div className="min-w-0 text-[11px]">
                <p className="font-bold text-emerald-800">
                  Replying to{" "}
                  {profilesById[replyTo.sender_id]?.display_name || "Batchmate"}
                </p>
                <p className="text-slate-600 truncate">
                  {replyTo.body || "Media attachment"}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {editingMsg && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 border-l-4 border-amber-500 px-3 py-1.5 text-[11px]">
              <span className="font-semibold text-amber-900">
                Editing message
              </span>
              <button
                type="button"
                onClick={() => {
                  setEditingMsg(null);
                  setText("");
                }}
                className="text-amber-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          {mediaPreview && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 p-2">
              <div className="flex items-center gap-2 min-w-0">
                {mediaKind === "image" ? (
                  <img
                    src={mediaPreview}
                    alt="Preview"
                    className="h-12 w-12 rounded-lg object-cover"
                  />
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-900 text-white">
                    <Video className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">
                    {mediaFile?.name}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    {mediaKind === "video"
                      ? "Video ready (max 25 MB)"
                      : "Photo ready (auto-compressed)"}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={clearMedia}
                className="rounded-full p-1 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={handleSend}
        className="flex items-center gap-1.5 bg-[#f0f2f5] px-2.5 py-2 border-t border-slate-200 shrink-0"
      >
        <input
          ref={fileImageRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handlePickFile(e, "image")}
        />
        <input
          ref={fileVideoRef}
          type="file"
          accept="video/*"
          className="hidden"
          onChange={(e) => handlePickFile(e, "video")}
        />

        <button
          type="button"
          onClick={() => fileImageRef.current?.click()}
          disabled={sending || Boolean(editingMsg)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200 disabled:opacity-40"
          title="Attach photo"
        >
          <ImageIcon className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => fileVideoRef.current?.click()}
          disabled={sending || Boolean(editingMsg)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-600 hover:bg-slate-200 disabled:opacity-40"
          title="Attach video (max 25 MB)"
        >
          <Video className="h-5 w-5" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          placeholder="Message batch group..."
          className="flex-1 rounded-full bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 border border-slate-200 focus:outline-none focus:border-emerald-500"
        />

        <button
          type="submit"
          disabled={sending || (!text.trim() && !mediaFile)}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#075e54] text-white shadow-sm active:scale-95 disabled:opacity-40 transition"
          aria-label="Send message"
        >
          {sending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Send className="h-4 w-4" />
          )}
        </button>
      </form>

      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[1000] bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 rounded-full bg-white/15 p-2 text-white"
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightboxUrl}
            alt="Chat attachment"
            className="max-h-[85dvh] max-w-full rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
