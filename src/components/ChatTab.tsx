"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  CheckCheck,
  Download,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  Pencil,
  PhoneCall,
  Pin,
  PinOff,
  Reply,
  Search,
  Send,
  Smile,
  Square,
  Sticker,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  compressImageToLimit,
  deleteFromCloudinary,
  detectMediaKind,
  getCloudinaryVideoPosterUrl,
  inferCloudinaryResourceTypeFromUrl,
  optimizeCloudinaryImageUrl,
  toCloudinaryResourceType,
  uploadToCloudinary,
} from "@/lib/cloudinary-client";
import {
  deleteAudioFromSupabase,
  isSupabaseAudioUrl,
  uploadAudioToSupabase,
} from "@/lib/supabase-audio";
import {
  EMOJI_CATEGORIES,
  TOUR_STICKERS,
  getStickerById,
  type TourSticker,
} from "@/lib/chat-packs";
import {
  LiveVideoCallModal,
  type CallParticipant,
} from "@/components/LiveVideoCallModal";
import type { ChatMessage, ChatReaction, Profile } from "@/lib/types";

const QUICK_EMOJIS = ["👍", "❤️", "😂", "🔥", "🎉", "🚗"];
const MAX_MEDIA_BYTES = 35 * 1024 * 1024; // 35 MB limit

function isPureShortEmojiMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 16) return false;
  const withoutEmoji = trimmed
    .replace(/\p{Extended_Pictographic}|\uFE0F|\u200D|\s/gu, "")
    .trim();
  return withoutEmoji.length === 0;
}

async function imageUrlToFile(src: string, fallbackName: string): Promise<File | null> {
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    if (!blob.type.startsWith("image/") && blob.size === 0) return null;
    const ext = (blob.type.split("/")[1] || "png").split(";")[0];
    return new File([blob], `${fallbackName}.${ext}`, {
      type: blob.type || "image/png",
    });
  } catch {
    return null;
  }
}

interface ChatTabProps {
  currentUser: Profile;
  profiles: Profile[];
  messages: ChatMessage[];
  reactions: ChatReaction[];
  onRefresh: () => void;
  onMessageUpsert?: (msg: ChatMessage) => void;
  onPrependOlderMessages?: (msgs: ChatMessage[]) => void;
  onReactionUpsert?: (reaction: ChatReaction) => void;
  onReactionRemove?: (reactionId: string) => void;
}

function formatTimer(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function ChatTab({
  currentUser,
  profiles,
  messages,
  reactions,
  onRefresh,
  onMessageUpsert,
  onPrependOlderMessages,
  onReactionUpsert,
  onReactionRemove,
}: ChatTabProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMoreOlder, setHasMoreOlder] = useState(messages.length >= 80);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [activeMsgMenu, setActiveMsgMenu] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [onlineIds, setOnlineIds] = useState<string[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});

  // Attachments (Photo, Video, Audio, Other File)
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState<
    "image" | "video" | "audio" | "file" | null
  >(null);
  const [mediaPreview, setMediaPreview] = useState<string | null>(null);
  const [attachMenuOpen, setAttachMenuOpen] = useState(false);

  // Emoji & Sticker tray
  const [pickerTab, setPickerTab] = useState<"emoji" | "sticker" | null>(null);
  const [emojiCatIdx, setEmojiCatIdx] = useState(0);

  // Voice Note recording
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSecs, setRecordingSecs] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordSecsRef = useRef(0);

  // Live Video Call state
  const [callParticipants, setCallParticipants] = useState<CallParticipant[]>(
    []
  );
  const [videoCallOpen, setVideoCallOpen] = useState(false);

  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const fileImageRef = useRef<HTMLInputElement | null>(null);
  const fileVideoRef = useRef<HTMLInputElement | null>(null);
  const fileAudioRef = useRef<HTMLInputElement | null>(null);
  const fileOtherRef = useRef<HTMLInputElement | null>(null);
  const fileCustomStickerRef = useRef<HTMLInputElement | null>(null);
  const channelRef = useRef<
    ReturnType<ReturnType<typeof createClient>["channel"]> | null
  >(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const profilesById = useMemo(
    () => Object.fromEntries(profiles.map((p) => [p.id, p])),
    [profiles]
  );

  const messagesById = useMemo(
    () => Object.fromEntries(messages.map((m) => [m.id, m])),
    [messages]
  );

  const reactionsByMessageId = useMemo(() => {
    const grouped: Record<string, ChatReaction[]> = {};
    for (const r of reactions) {
      if (!grouped[r.message_id]) grouped[r.message_id] = [];
      grouped[r.message_id].push(r);
    }
    return grouped;
  }, [reactions]);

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
        m.media_name?.toLowerCase().includes(q) ||
        profilesById[m.sender_id]?.display_name.toLowerCase().includes(q)
    );
  }, [messages, searchQuery, profilesById]);

  // Realtime Presence & Typing indicator channel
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

  // Monitor active live video call participants without joining yet
  useEffect(() => {
    if (videoCallOpen) return;
    const supabase = createClient();
    const callObserver = supabase.channel("batch-video-call-room");

    callObserver
      .on("presence", { event: "sync" }, () => {
        const state = callObserver.presenceState<CallParticipant>();
        const list: CallParticipant[] = [];
        for (const metas of Object.values(state)) {
          if (metas[0]) list.push(metas[0]);
        }
        setCallParticipants(list);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(callObserver);
    };
  }, [videoCallOpen]);

  // Scroll to bottom when new messages arrive if already near bottom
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

  // Cleanup recorder if component unmounts mid-recording
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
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

  function setComposerValue(val: string) {
    setText(val);
    if (composerRef.current && composerRef.current.innerText !== val) {
      composerRef.current.innerText = val;
    }
  }

  function handleTextChange(val: string) {
    setText(val);
    broadcastTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => broadcastTyping(false), 2500);
  }

  async function loadOlderMessages() {
    if (loadingOlder || messages.length === 0) return;
    setLoadingOlder(true);
    try {
      const oldest = messages.reduce((min, m) =>
        m.created_at < min.created_at ? m : min
      );
      const supabase = createClient();
      const { data } = await supabase
        .from("chat_messages")
        .select("*")
        .lt("created_at", oldest.created_at)
        .order("created_at", { ascending: false })
        .limit(80);
      if (data) {
        if (data.length < 80) setHasMoreOlder(false);
        const chronological = data.slice().reverse() as ChatMessage[];
        onPrependOlderMessages?.(chronological);
      }
    } finally {
      setLoadingOlder(false);
    }
  }

  function handlePickFile(
    e: React.ChangeEvent<HTMLInputElement>,
    forcedKind?: "image" | "video" | "audio" | "file"
  ) {
    setError(null);
    setAttachMenuOpen(false);
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > MAX_MEDIA_BYTES) {
      setError("File must be 35 MB or smaller for mobile sharing.");
      return;
    }

    const kind = forcedKind || detectMediaKind(file);
    if (mediaPreview) URL.revokeObjectURL(mediaPreview);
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

  async function startVoiceRecording() {
    setError(null);
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError("Voice recording is not supported on this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      recordedChunksRef.current = [];
      recordSecsRef.current = 0;
      setRecordingSecs(0);

      const mimeOptions = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        "audio/ogg",
        "video/webm",
      ];
      const supportedMime =
        typeof MediaRecorder.isTypeSupported === "function"
          ? mimeOptions.find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;
      let recorder: MediaRecorder;
      try {
        recorder = supportedMime
          ? new MediaRecorder(stream, {
              mimeType: supportedMime,
              audioBitsPerSecond: 32000,
            })
          : new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
      } catch {
        recorder = supportedMime
          ? new MediaRecorder(stream, { mimeType: supportedMime })
          : new MediaRecorder(stream);
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunksRef.current.push(ev.data);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      setPickerTab(null);
      setAttachMenuOpen(false);

      recordTimerRef.current = setInterval(() => {
        recordSecsRef.current += 1;
        setRecordingSecs(recordSecsRef.current);
      }, 1000);
    } catch {
      setError("Microphone permission denied. Enable mic in browser settings.");
    }
  }

  function cancelVoiceRecording() {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // Ignore stop race
      }
    }
    mediaRecorderRef.current = null;
    recordedChunksRef.current = [];
    recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    recordStreamRef.current = null;
    setIsRecording(false);
    setRecordingSecs(0);
  }

  async function sendVoiceRecording() {
    const rec = mediaRecorderRef.current;
    if (!rec || sending) return;

    const secs = Math.max(1, recordSecsRef.current);
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }

    setError(null);
    setSending(true);
    try {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          setTimeout(resolve, 80);
        };
        const guardTimer = setTimeout(finish, 2500);
        rec.onstop = () => {
          clearTimeout(guardTimer);
          finish();
        };
        if (rec.state !== "inactive") {
          try {
            if (rec.state === "recording" && typeof rec.requestData === "function") {
              rec.requestData();
            }
            rec.stop();
          } catch {
            clearTimeout(guardTimer);
            finish();
          }
        } else {
          clearTimeout(guardTimer);
          finish();
        }
      });

      const rawMime =
        rec.mimeType || recordedChunksRef.current[0]?.type || "audio/webm";
      const cleanMime = rawMime.split(";")[0].trim() || "audio/webm";
      const ext = cleanMime.includes("mp4") || cleanMime.includes("aac")
        ? "m4a"
        : cleanMime.includes("ogg")
        ? "ogg"
        : cleanMime.includes("wav")
        ? "wav"
        : cleanMime.includes("mpeg")
        ? "mp3"
        : "webm";

      const blob = new Blob(recordedChunksRef.current, { type: cleanMime });
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
      mediaRecorderRef.current = null;
      recordedChunksRef.current = [];
      setIsRecording(false);
      setRecordingSecs(0);

      if (blob.size === 0) {
        setError("Recording was empty — please speak for at least 1 second.");
        return;
      }

      const voiceFile = new File([blob], `voice-${Date.now()}.${ext}`, {
        type: cleanMime,
      });
      const uploaded = await uploadAudioToSupabase(
        voiceFile,
        "chat",
        currentUser.id
      );
      const supabase = createClient();

      const { data: insertedMsg, error: insErr } = await supabase
        .from("chat_messages")
        .insert({
          sender_id: currentUser.id,
          body: null,
          media_type: "audio",
          media_url: uploaded.url,
          media_public_id: uploaded.storagePath,
          media_name: `Voice Note (${formatTimer(secs)})`,
          reply_to_id: replyTo?.id || null,
        })
        .select("*")
        .single();
      if (insErr) throw insErr;

      setReplyTo(null);
      if (insertedMsg && onMessageUpsert) {
        onMessageUpsert(insertedMsg as ChatMessage);
      } else {
        onRefresh();
      }
      setTimeout(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      }, 60);
    } catch (err) {
      setIsRecording(false);
      setRecordingSecs(0);
      setError(
        err instanceof Error ? err.message : "Failed to send voice note"
      );
    } finally {
      setSending(false);
    }
  }

  async function sendSticker(sticker: TourSticker) {
    setError(null);
    setSending(true);
    setPickerTab(null);
    try {
      const supabase = createClient();
      const { data: insertedMsg, error: insErr } = await supabase
        .from("chat_messages")
        .insert({
          sender_id: currentUser.id,
          body: sticker.id,
          media_type: "sticker",
          media_url: null,
          media_public_id: null,
          media_name: sticker.label,
          reply_to_id: replyTo?.id || null,
        })
        .select("*")
        .single();
      if (insErr) throw insErr;
      setReplyTo(null);
      if (insertedMsg && onMessageUpsert) {
        onMessageUpsert(insertedMsg as ChatMessage);
      } else {
        onRefresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send sticker");
    } finally {
      setSending(false);
    }
  }

  async function sendStickerFile(file: File) {
    setError(null);
    setSending(true);
    setPickerTab(null);
    try {
      const keepOriginalFormat =
        file.type === "image/gif" ||
        file.type === "image/webp" ||
        (file.type === "image/png" && file.size <= 1.2 * 1024 * 1024);
      const prepared = keepOriginalFormat
        ? file
        : await compressImageToLimit(file, 700 * 1024, 512);
      const uploaded = await uploadToCloudinary(prepared, "chat", "image");
      const supabase = createClient();
      const { data: insertedMsg, error: insErr } = await supabase
        .from("chat_messages")
        .insert({
          sender_id: currentUser.id,
          body: "custom",
          media_type: "sticker",
          media_url: uploaded.url,
          media_public_id: uploaded.publicId,
          media_name: file.name || "Keyboard Sticker",
          reply_to_id: replyTo?.id || null,
        })
        .select("*")
        .single();
      if (insErr) throw insErr;
      setReplyTo(null);
      if (insertedMsg && onMessageUpsert) {
        onMessageUpsert(insertedMsg as ChatMessage);
      } else {
        onRefresh();
      }
      setTimeout(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      }, 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send sticker");
    } finally {
      setSending(false);
    }
  }

  async function handleSendCustomSticker(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await sendStickerFile(file);
  }

  function extractImageFileFromTransfer(
    transfer: DataTransfer | null | undefined
  ): File | null {
    if (!transfer) return null;
    if (transfer.files && transfer.files.length > 0) {
      const img = Array.from(transfer.files).find((f) =>
        f.type.startsWith("image/")
      );
      if (img) return img;
    }
    if (transfer.items && transfer.items.length > 0) {
      for (const item of Array.from(transfer.items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) return f;
        }
      }
    }
    return null;
  }

  async function submitCurrentMessage() {
    setError(null);
    const currentText = composerRef.current
      ? composerRef.current.innerText
      : text;
    const trimmed = currentText.trim();
    if (!trimmed && !mediaFile) return;

    setSending(true);
    setPickerTab(null);
    setAttachMenuOpen(false);
    broadcastTyping(false);

    try {
      const supabase = createClient();

      if (editingMsg) {
        const { data: updatedMsg, error: upErr } = await supabase
          .from("chat_messages")
          .update({
            body: trimmed,
            edited_at: new Date().toISOString(),
          })
          .eq("id", editingMsg.id)
          .select("*")
          .single();
        if (upErr) throw upErr;
        setEditingMsg(null);
        setComposerValue("");
        if (updatedMsg && onMessageUpsert) {
          onMessageUpsert(updatedMsg as ChatMessage);
        } else {
          onRefresh();
        }
        return;
      }

      let mediaUrl: string | null = null;
      let mediaPublicId: string | null = null;
      let finalMediaType: "image" | "video" | "audio" | "file" | null = null;
      let mediaName: string | null = null;

      if (mediaFile && mediaKind) {
        if (mediaKind === "audio") {
          const uploadedAudio = await uploadAudioToSupabase(
            mediaFile,
            "chat",
            currentUser.id
          );
          mediaUrl = uploadedAudio.url;
          mediaPublicId = uploadedAudio.storagePath;
        } else {
          let uploadFile = mediaFile;
          if (mediaKind === "image") {
            uploadFile = await compressImageToLimit(
              mediaFile,
              900 * 1024,
              1280
            );
          }
          const uploadedCloud = await uploadToCloudinary(
            uploadFile,
            "chat",
            toCloudinaryResourceType(mediaKind)
          );
          mediaUrl = uploadedCloud.url;
          mediaPublicId = uploadedCloud.publicId;
        }
        finalMediaType = mediaKind;
        mediaName = mediaFile.name;
      }

      const { data: insertedMsg, error: insErr } = await supabase
        .from("chat_messages")
        .insert({
          sender_id: currentUser.id,
          body: trimmed || null,
          media_type: finalMediaType,
          media_url: mediaUrl,
          media_public_id: mediaPublicId,
          media_name: mediaName,
          reply_to_id: replyTo?.id || null,
        })
        .select("*")
        .single();

      if (insErr) throw insErr;

      setComposerValue("");
      setReplyTo(null);
      clearMedia();
      if (insertedMsg && onMessageUpsert) {
        onMessageUpsert(insertedMsg as ChatMessage);
      } else {
        onRefresh();
      }
      setTimeout(() => {
        if (listRef.current) {
          listRef.current.scrollTop = listRef.current.scrollHeight;
        }
      }, 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send message");
    } finally {
      setSending(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    await submitCurrentMessage();
  }

  async function toggleReaction(messageId: string, emoji: string) {
    const supabase = createClient();
    const existing = (reactionsByMessageId[messageId] || []).find(
      (r) => r.user_id === currentUser.id && r.emoji === emoji
    );

    setActiveMsgMenu(null);
    if (existing) {
      onReactionRemove?.(existing.id);
      await supabase.from("chat_reactions").delete().eq("id", existing.id);
    } else {
      const { data: inserted } = await supabase
        .from("chat_reactions")
        .insert({
          message_id: messageId,
          user_id: currentUser.id,
          emoji,
        })
        .select("*")
        .single();
      if (inserted && onReactionUpsert) {
        onReactionUpsert(inserted as ChatReaction);
      } else if (!onReactionUpsert) {
        onRefresh();
      }
    }
  }

  async function togglePin(msg: ChatMessage) {
    if (currentUser.role !== "admin") return;
    const supabase = createClient();
    setActiveMsgMenu(null);
    const { data: updated } = await supabase
      .from("chat_messages")
      .update({ is_pinned: !msg.is_pinned })
      .eq("id", msg.id)
      .select("*")
      .single();
    if (updated && onMessageUpsert) {
      onMessageUpsert(updated as ChatMessage);
    } else {
      onRefresh();
    }
  }

  async function deleteMessage(msg: ChatMessage) {
    const supabase = createClient();
    setActiveMsgMenu(null);
    if (msg.media_public_id && msg.media_type) {
      if (isSupabaseAudioUrl(msg.media_url)) {
        await deleteAudioFromSupabase(msg.media_public_id || msg.media_url);
      } else {
        const mapped = inferCloudinaryResourceTypeFromUrl(
          msg.media_url,
          msg.media_type === "sticker" ? "image" : msg.media_type
        );
        await deleteFromCloudinary(msg.media_public_id, mapped);
      }
    }
    const { data: updated } = await supabase
      .from("chat_messages")
      .update({
        is_deleted: true,
        body: null,
        media_url: null,
        media_public_id: null,
        media_type: null,
        media_name: null,
        is_pinned: false,
      })
      .eq("id", msg.id)
      .select("*")
      .single();
    if (updated && onMessageUpsert) {
      onMessageUpsert(updated as ChatMessage);
    } else {
      onRefresh();
    }
  }

  function handleScroll() {
    const el = listRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(dist > 220);
  }

  const typingList = Object.values(typingUsers);

  return (
    <div className="flex flex-col h-[calc(100dvh-10.5rem)] min-h-[440px] rounded-3xl overflow-hidden border border-slate-200 bg-[#efeae2] shadow-sm">
      {/* WhatsApp-style Group Chat Header */}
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

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setVideoCallOpen(true)}
            className={`relative inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
              callParticipants.length > 0
                ? "bg-emerald-500 text-white animate-pulse shadow-sm"
                : "bg-white/15 text-white hover:bg-white/25"
            }`}
            title="Start or join live group video call"
          >
            <Video className="h-3.5 w-3.5" />
            <span>
              {callParticipants.length > 0
                ? `Join (${callParticipants.length})`
                : "Video Call"}
            </span>
          </button>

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
      </div>

      {/* Live Video Call Active Banner */}
      {callParticipants.length > 0 && (
        <div className="bg-emerald-600 text-white px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <PhoneCall className="h-4 w-4 animate-bounce shrink-0" />
            <p className="font-semibold truncate">
              Live Video Call ({callParticipants.length} active:{" "}
              {callParticipants
                .map((p) => p.name)
                .slice(0, 3)
                .join(", ")}
              )
            </p>
          </div>
          <button
            type="button"
            onClick={() => setVideoCallOpen(true)}
            className="shrink-0 rounded-full bg-white text-emerald-800 px-3 py-1 text-[11px] font-extrabold shadow-xs active:scale-95"
          >
            Join Now
          </button>
        </div>
      )}

      {/* Search Bar */}
      {searchOpen && (
        <div className="bg-white px-3 py-2 border-b border-slate-200 flex items-center gap-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search messages, files, or batchmate..."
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

      {/* Pinned Announcement Banner */}
      {pinnedMessages.length > 0 && (
        <div className="bg-amber-50 border-b border-amber-200 px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Pin className="h-3.5 w-3.5 shrink-0 text-amber-600" />
            <p className="text-xs font-medium text-amber-950 truncate">
              {pinnedMessages[pinnedMessages.length - 1].body ||
                pinnedMessages[pinnedMessages.length - 1].media_name ||
                "Pinned media"}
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

      {/* Messages Feed */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="relative flex-1 overflow-y-auto px-3 py-3 space-y-2"
      >
        {hasMoreOlder && !searchQuery.trim() && messages.length >= 80 && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              onClick={loadOlderMessages}
              disabled={loadingOlder}
              className="rounded-full bg-white/90 px-3.5 py-1 text-[11px] font-semibold text-slate-700 border border-slate-200 shadow-2xs hover:bg-white disabled:opacity-50"
            >
              {loadingOlder ? "Loading older..." : "Load older messages"}
            </button>
          </div>
        )}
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
            const msgReactions = reactionsByMessageId[msg.id] || [];

            const groupedReactions = msgReactions.reduce<
              Record<string, { count: number; mine: boolean }>
            >((acc, r) => {
              if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false };
              acc[r.emoji].count += 1;
              if (r.user_id === currentUser.id) acc[r.emoji].mine = true;
              return acc;
            }, {});

            const builtInSticker =
              msg.media_type === "sticker" && !msg.media_url
                ? getStickerById(msg.body)
                : null;
            const isStickerMsg = msg.media_type === "sticker" && !msg.is_deleted;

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
                          src={optimizeCloudinaryImageUrl(
                            sender.avatar_url,
                            96
                          )}
                          alt={sender.display_name}
                          loading="lazy"
                          decoding="async"
                          className="h-7 w-7 rounded-full object-cover border border-white shadow-2xs"
                        />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-slate-700 text-[10px] font-bold text-white">
                          {(sender?.display_name || "U").slice(0, 2).toUpperCase()}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="relative max-w-[82%] sm:max-w-[74%]">
                    <div
                      onClick={() =>
                        !msg.is_deleted &&
                        setActiveMsgMenu((cur) =>
                          cur === msg.id ? null : msg.id
                        )
                      }
                      className={`rounded-2xl px-3 py-2 shadow-xs cursor-pointer ${
                        isStickerMsg
                          ? "bg-white/85 backdrop-blur-sm text-slate-900 border border-white"
                          : isMine
                          ? "bg-[#d9fdd3] text-slate-900 rounded-br-sm"
                          : "bg-white text-slate-900 rounded-bl-sm"
                      }`}
                    >
                      {/* Sender Name */}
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

                      {/* Quoted Reply */}
                      {replied && !msg.is_deleted && (
                        <div className="mb-1.5 rounded-xl border-l-4 border-emerald-600 bg-black/5 px-2.5 py-1.5 text-[11px]">
                          <p className="font-bold text-emerald-800">
                            {profilesById[replied.sender_id]?.display_name ||
                              "Batchmate"}
                          </p>
                          <p className="text-slate-600 truncate">
                            {replied.is_deleted
                              ? "Deleted message"
                              : replied.media_type === "sticker"
                              ? `🎭 Sticker: ${replied.media_name || "Tour Sticker"}`
                              : replied.media_type === "audio"
                              ? `🎙️ ${replied.media_name || "Voice Note"}`
                              : replied.media_type === "file"
                              ? `📎 ${replied.media_name || "File"}`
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
                          {msg.media_type === "sticker" && builtInSticker && (
                            <div
                              className={`my-0.5 rounded-2xl bg-gradient-to-br ${builtInSticker.gradient} px-4 py-3 text-center text-white shadow-sm min-w-[140px]`}
                            >
                              <div className="text-4xl leading-none drop-shadow-sm">
                                {builtInSticker.emoji}
                              </div>
                              <p className="mt-1.5 text-xs font-extrabold tracking-tight">
                                {builtInSticker.label}
                              </p>
                              <p className="text-[10px] text-white/85">
                                {builtInSticker.subtitle}
                              </p>
                            </div>
                          )}

                          {msg.media_type === "sticker" && msg.media_url && (
                            <img
                              src={optimizeCloudinaryImageUrl(
                                msg.media_url,
                                380
                              )}
                              alt={msg.media_name || "Custom sticker"}
                              loading="lazy"
                              decoding="async"
                              onClick={(e) => {
                                e.stopPropagation();
                                setLightboxUrl(msg.media_url);
                              }}
                              className="my-0.5 h-32 w-32 rounded-2xl object-contain"
                            />
                          )}

                          {msg.media_url && msg.media_type === "image" && (
                            <img
                              src={optimizeCloudinaryImageUrl(
                                msg.media_url,
                                720
                              )}
                              alt="Chat photo"
                              loading="lazy"
                              decoding="async"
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
                              poster={getCloudinaryVideoPosterUrl(
                                msg.media_url,
                                640
                              )}
                              controls
                              playsInline
                              preload="none"
                              onClick={(e) => e.stopPropagation()}
                              className="mb-1.5 max-h-60 w-full rounded-xl bg-black"
                            />
                          )}

                          {msg.media_url && msg.media_type === "audio" && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mb-1 rounded-xl bg-black/5 p-2 min-w-[215px] space-y-1"
                            >
                              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900">
                                <Mic className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                                <span className="truncate">
                                  {msg.media_name || "Voice Note"}
                                </span>
                              </div>
                              <audio
                                src={msg.media_url}
                                controls
                                preload={
                                  idx >= visibleMessages.length - 3
                                    ? "auto"
                                    : "metadata"
                                }
                                className="h-8 w-full"
                              />
                            </div>
                          )}

                          {msg.media_url && msg.media_type === "file" && (
                            <a
                              href={msg.media_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              download={msg.media_name || undefined}
                              onClick={(e) => e.stopPropagation()}
                              className="mb-1 flex items-center justify-between gap-2.5 rounded-xl bg-black/5 hover:bg-black/10 px-3 py-2 text-xs transition"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <FileText className="h-5 w-5 text-indigo-600 shrink-0" />
                                <span className="font-semibold text-slate-900 truncate">
                                  {msg.media_name || "Shared File"}
                                </span>
                              </div>
                              <Download className="h-4 w-4 text-slate-600 shrink-0" />
                            </a>
                          )}

                          {msg.body && !isStickerMsg && (
                            <p
                              className={`leading-snug whitespace-pre-wrap break-words ${
                                isPureShortEmojiMessage(msg.body)
                                  ? "text-3xl py-0.5"
                                  : "text-[13px]"
                              }`}
                            >
                              {msg.body}
                            </p>
                          )}
                        </>
                      )}

                      {/* Timestamp & Read Tick */}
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

                    {/* Reactions Strip */}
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

                    {/* Message Action Popover */}
                    {activeMsgMenu === msg.id && !msg.is_deleted && (
                      <div
                        className={`mt-1.5 rounded-2xl bg-white border border-slate-200 p-2 shadow-xl z-20 space-y-2 ${
                          isMine ? "ml-auto" : "mr-auto"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-1 max-w-[230px]">
                          {[...QUICK_EMOJIS, "😍", "🙏", "🥳", "🤤"].map(
                            (em) => (
                              <button
                                key={em}
                                type="button"
                                onClick={() => toggleReaction(msg.id, em)}
                                className="h-7 w-7 rounded-full hover:bg-slate-100 text-base flex items-center justify-center"
                              >
                                {em}
                              </button>
                            )
                          )}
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
                          {isMine && msg.body && !isStickerMsg && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsg(msg);
                                setComposerValue(msg.body || "");
                                setReplyTo(null);
                                setActiveMsgMenu(null);
                                composerRef.current?.focus();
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

      {/* Emoji & Sticker Drawer */}
      {pickerTab && (
        <div className="bg-white border-t border-slate-200 p-2.5 max-h-60 overflow-y-auto shrink-0 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPickerTab("emoji")}
                className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                  pickerTab === "emoji"
                    ? "bg-[#075e54] text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                😀 Emojis
              </button>
              <button
                type="button"
                onClick={() => setPickerTab("sticker")}
                className={`rounded-full px-3 py-1 text-[11px] font-bold ${
                  pickerTab === "sticker"
                    ? "bg-[#075e54] text-white"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                🎭 Stickers
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPickerTab(null)}
              className="rounded-full p-1 text-slate-400 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {pickerTab === "emoji" ? (
            <div className="space-y-2">
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
                {EMOJI_CATEGORIES.map((cat, i) => (
                  <button
                    key={cat.label}
                    type="button"
                    onClick={() => setEmojiCatIdx(i)}
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                      emojiCatIdx === i
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-8 gap-1">
                {EMOJI_CATEGORIES[emojiCatIdx].emojis.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setComposerValue(text + em)}
                    className="h-9 rounded-xl hover:bg-slate-100 active:scale-90 text-xl flex items-center justify-center transition"
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold text-slate-500">
                  Tap any Home Tour sticker to send right away:
                </p>
                <button
                  type="button"
                  onClick={() => fileCustomStickerRef.current?.click()}
                  className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[10px] font-bold text-indigo-700"
                >
                  + Upload Sticker
                </button>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {TOUR_STICKERS.map((sticker) => (
                  <button
                    key={sticker.id}
                    type="button"
                    onClick={() => sendSticker(sticker)}
                    className={`rounded-2xl bg-gradient-to-br ${sticker.gradient} p-2 text-center text-white shadow-xs active:scale-95 transition`}
                  >
                    <div className="text-2xl leading-none">{sticker.emoji}</div>
                    <p className="mt-1 text-[10px] font-extrabold truncate">
                      {sticker.label}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Attachments Tray (Photo, Video, Audio, Any File — all stored on Cloudinary) */}
      {attachMenuOpen && (
        <div className="bg-white border-t border-slate-200 px-3 py-2.5 flex items-center justify-around gap-2 shrink-0">
          <button
            type="button"
            onClick={() => fileImageRef.current?.click()}
            className="flex flex-col items-center gap-1 rounded-2xl px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-indigo-700">
              <ImageIcon className="h-4 w-4" />
            </span>
            Photo
          </button>
          <button
            type="button"
            onClick={() => fileVideoRef.current?.click()}
            className="flex flex-col items-center gap-1 rounded-2xl px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-rose-100 text-rose-700">
              <Video className="h-4 w-4" />
            </span>
            Video
          </button>
          <button
            type="button"
            onClick={() => fileAudioRef.current?.click()}
            className="flex flex-col items-center gap-1 rounded-2xl px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <Mic className="h-4 w-4" />
            </span>
            Audio
          </button>
          <button
            type="button"
            onClick={() => fileOtherRef.current?.click()}
            className="flex flex-col items-center gap-1 rounded-2xl px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-100 text-amber-700">
              <FileText className="h-4 w-4" />
            </span>
            File
          </button>
        </div>
      )}

      {/* Reply / Edit / Media Preview Strip */}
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
                  {replyTo.body || replyTo.media_name || "Media attachment"}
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
                  setComposerValue("");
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
                ) : mediaKind === "video" ? (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-slate-900 text-white">
                    <Video className="h-5 w-5" />
                  </div>
                ) : mediaKind === "audio" ? (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-emerald-600 text-white">
                    <Mic className="h-5 w-5" />
                  </div>
                ) : (
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-indigo-600 text-white">
                    <FileText className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-800 truncate">
                    {mediaFile?.name}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Ready to upload to{" "}
                    {mediaKind === "audio" ? "Supabase" : "Cloudinary"} (
                    {mediaKind})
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

      {/* Hidden File Inputs */}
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
      <input
        ref={fileAudioRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => handlePickFile(e, "audio")}
      />
      <input
        ref={fileOtherRef}
        type="file"
        accept="*/*"
        className="hidden"
        onChange={(e) => handlePickFile(e)}
      />
      <input
        ref={fileCustomStickerRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleSendCustomSticker}
      />

      {/* Voice Recording Bar or Normal Composer */}
      {isRecording ? (
        <div className="flex items-center justify-between gap-2 bg-rose-50 px-3 py-2.5 border-t border-rose-200 shrink-0">
          <div className="flex items-center gap-2 text-rose-700">
            <span className="h-3 w-3 rounded-full bg-rose-600 animate-ping" />
            <span className="text-xs font-extrabold">
              Recording Voice Note... {formatTimer(recordingSecs)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cancelVoiceRecording}
              className="rounded-full bg-white border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={sendVoiceRecording}
              disabled={sending}
              className="inline-flex items-center gap-1 rounded-full bg-[#075e54] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs"
            >
              {sending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Square className="h-3 w-3 fill-current" />
              )}
              Send Voice
            </button>
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleSend}
          className="flex items-center gap-1 bg-[#f0f2f5] px-2 py-2 border-t border-slate-200 shrink-0"
        >
          <button
            type="button"
            onClick={() => {
              setAttachMenuOpen(false);
              setPickerTab((cur) => (cur ? null : "emoji"));
            }}
            disabled={sending || Boolean(editingMsg)}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
              pickerTab === "emoji"
                ? "bg-emerald-100 text-emerald-700"
                : "text-slate-600 hover:bg-slate-200"
            }`}
            title="Emojis & Stickers"
          >
            <Smile className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setAttachMenuOpen(false);
              setPickerTab((cur) => (cur === "sticker" ? null : "sticker"));
            }}
            disabled={sending || Boolean(editingMsg)}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
              pickerTab === "sticker"
                ? "bg-emerald-100 text-emerald-700"
                : "text-slate-600 hover:bg-slate-200"
            }`}
            title="Tour Stickers"
          >
            <Sticker className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setPickerTab(null);
              setAttachMenuOpen((v) => !v);
            }}
            disabled={sending || Boolean(editingMsg)}
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition disabled:opacity-40 ${
              attachMenuOpen
                ? "bg-indigo-100 text-indigo-700"
                : "text-slate-600 hover:bg-slate-200"
            }`}
            title="Attach Photo, Video, Audio, or File"
          >
            <Paperclip className="h-5 w-5" />
          </button>

          <div className="relative flex-1 min-w-0">
            {!text && (
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs sm:text-sm text-slate-400 truncate max-w-[calc(100%-1.5rem)]">
                Message, emoji or keyboard sticker...
              </span>
            )}
            <div
              ref={composerRef}
              contentEditable={!sending}
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label="Message batch group (supports emojis and keyboard stickers)"
              onBeforeInput={(e) => {
                const nativeEv = e.nativeEvent as InputEvent & {
                  dataTransfer?: DataTransfer | null;
                };
                const stickerFile = extractImageFileFromTransfer(
                  nativeEv?.dataTransfer
                );
                if (stickerFile) {
                  e.preventDefault();
                  void sendStickerFile(stickerFile);
                }
              }}
              onPaste={(e) => {
                const stickerFile = extractImageFileFromTransfer(
                  e.clipboardData
                );
                if (stickerFile) {
                  e.preventDefault();
                  void sendStickerFile(stickerFile);
                  return;
                }
                const html = e.clipboardData?.getData("text/html") || "";
                const imgMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
                if (imgMatch?.[1]) {
                  e.preventDefault();
                  void imageUrlToFile(
                    imgMatch[1],
                    `keyboard-sticker-${Date.now()}`
                  ).then((f) => {
                    if (f) void sendStickerFile(f);
                  });
                  return;
                }
                const plain = e.clipboardData?.getData("text/plain");
                if (plain) {
                  e.preventDefault();
                  const el = e.currentTarget;
                  const sel = window.getSelection();
                  if (sel && sel.rangeCount > 0) {
                    const range = sel.getRangeAt(0);
                    range.deleteContents();
                    const node = document.createTextNode(plain);
                    range.insertNode(node);
                    range.setStartAfter(node);
                    range.collapse(true);
                    sel.removeAllRanges();
                    sel.addRange(range);
                  } else {
                    el.innerText += plain;
                  }
                  handleTextChange(el.innerText.replace(/^\n$/, ""));
                }
              }}
              onInput={(e) => {
                const el = e.currentTarget;
                const embeddedImg = el.querySelector("img");
                if (embeddedImg?.src) {
                  const src = embeddedImg.src;
                  embeddedImg.remove();
                  void imageUrlToFile(
                    src,
                    `keyboard-sticker-${Date.now()}`
                  ).then((f) => {
                    if (f) void sendStickerFile(f);
                  });
                }
                handleTextChange(el.innerText.replace(/^\n$/, ""));
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void submitCurrentMessage();
                }
              }}
              className="w-full min-h-[38px] max-h-24 overflow-y-auto rounded-3xl bg-white px-3.5 py-2 text-sm text-slate-900 border border-slate-200 focus:outline-none focus:border-emerald-500 whitespace-pre-wrap break-words"
            />
          </div>

          {!text.trim() && !mediaFile && !editingMsg ? (
            <button
              type="button"
              onClick={startVoiceRecording}
              disabled={sending}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white shadow-sm active:scale-95 transition"
              aria-label="Record voice message"
              title="Record Voice Note"
            >
              <Mic className="h-4 w-4" />
            </button>
          ) : (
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
          )}
        </form>
      )}

      {/* Lightbox */}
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

      {/* Live WebRTC Group Video Call Modal */}
      {videoCallOpen && (
        <LiveVideoCallModal
          currentUser={currentUser}
          profilesById={profilesById}
          onClose={() => setVideoCallOpen(false)}
        />
      )}
    </div>
  );
}