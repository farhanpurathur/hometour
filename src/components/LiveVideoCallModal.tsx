"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Camera,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type { Profile } from "@/lib/types";

export interface CallParticipant {
  user_id: string;
  name: string;
  avatar_url: string | null;
  joined_at: string;
}

interface RemotePeerStream {
  userId: string;
  stream: MediaStream;
}

interface LiveVideoCallModalProps {
  currentUser: Profile;
  profilesById: Record<string, Profile>;
  onClose: () => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function RemoteVideoTile({
  peer,
  profile,
}: {
  peer: RemotePeerStream;
  profile?: Profile;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (el) {
      el.srcObject = peer.stream;
    }
  }, [peer.stream]);

  return (
    <div className="relative overflow-hidden rounded-3xl bg-slate-900 border border-white/10 aspect-[3/4] sm:aspect-video flex items-center justify-center">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className="h-full w-full object-cover"
      />
      <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white">
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        <span>{profile?.display_name || "Batchmate"}</span>
      </div>
    </div>
  );
}

export function LiveVideoCallModal({
  currentUser,
  profilesById,
  onClose,
}: LiveVideoCallModalProps) {
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [participants, setParticipants] = useState<CallParticipant[]>([]);
  const [remoteStreams, setRemoteStreams] = useState<RemotePeerStream[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const channelRef = useRef<ReturnType<ReturnType<typeof createClient>["channel"]> | null>(null);

  const cleanupPeer = useCallback((remoteId: string) => {
    const pc = pcsRef.current.get(remoteId);
    if (pc) {
      pc.close();
      pcsRef.current.delete(remoteId);
    }
    setRemoteStreams((prev) => prev.filter((p) => p.userId !== remoteId));
  }, []);

  const sendSignal = useCallback(
    (
      to: string,
      kind: "offer" | "answer" | "ice",
      payloadData: Record<string, unknown>
    ) => {
      channelRef.current?.send({
        type: "broadcast",
        event: "rtc-signal",
        payload: {
          to,
          from: currentUser.id,
          kind,
          ...payloadData,
        },
      });
    },
    [currentUser.id]
  );

  const ensurePeerConnection = useCallback(
    (remoteId: string) => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(RTC_CONFIG);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          sendSignal(remoteId, "ice", {
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (event) => {
        const stream = event.streams[0];
        if (!stream) return;
        setRemoteStreams((prev) => {
          const exists = prev.some((p) => p.userId === remoteId);
          if (exists) {
            return prev.map((p) =>
              p.userId === remoteId ? { userId: remoteId, stream } : p
            );
          }
          return [...prev, { userId: remoteId, stream }];
        });
      };

      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed"
        ) {
          cleanupPeer(remoteId);
        }
      };

      pcsRef.current.set(remoteId, pc);
      return pc;
    },
    [cleanupPeer, sendSignal]
  );

  const initiateOffer = useCallback(
    async (remoteId: string) => {
      const pc = ensurePeerConnection(remoteId);
      if (pc.signalingState !== "stable") return;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      sendSignal(remoteId, "offer", { sdp: offer });
    },
    [ensurePeerConnection, sendSignal]
  );

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    async function startCallRoom() {
      // Acquire camera + mic with audio-only fallback
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user" },
            audio: true,
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
          }
        } catch {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              video: false,
              audio: true,
            });
            if (!active) {
              audioOnly.getTracks().forEach((t) => t.stop());
              return;
            }
            localStreamRef.current = audioOnly;
            setCamOff(true);
            setMediaNotice("Camera unavailable — joined with Audio only.");
          } catch {
            setCamOff(true);
            setMicMuted(true);
            setMediaNotice(
              "Camera/Mic blocked in browser — listening in view-only mode."
            );
          }
        }
      } else {
        setMediaNotice("Live media requires HTTPS or a modern browser.");
      }

      if (!active) return;

      const room = supabase.channel("batch-video-call-room", {
        config: { presence: { key: currentUser.id } },
      });

      room
        .on("presence", { event: "sync" }, () => {
          const state = room.presenceState<CallParticipant>();
          const flat: CallParticipant[] = [];
          const activePeerIds = new Set<string>();

          for (const [key, metas] of Object.entries(state)) {
            const m = metas[0];
            if (m) flat.push(m);
            if (key !== currentUser.id) activePeerIds.add(key);
          }
          setParticipants(flat);

          // Disconnect stale peers
          for (const remoteId of Array.from(pcsRef.current.keys())) {
            if (!activePeerIds.has(remoteId)) {
              cleanupPeer(remoteId);
            }
          }

          // Deterministic polite/impolite offer initiator by lexicographical ID
          for (const remoteId of activePeerIds) {
            if (currentUser.id < remoteId && !pcsRef.current.has(remoteId)) {
              void initiateOffer(remoteId);
            }
          }
        })
        .on("broadcast", { event: "rtc-signal" }, async ({ payload }) => {
          const msg = payload as {
            to: string;
            from: string;
            kind: "offer" | "answer" | "ice";
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
          };
          if (msg.to !== currentUser.id) return;

          const pc = ensurePeerConnection(msg.from);
          try {
            if (msg.kind === "offer" && msg.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              sendSignal(msg.from, "answer", { sdp: answer });
            } else if (msg.kind === "answer" && msg.sdp) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            } else if (msg.kind === "ice" && msg.candidate) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
            }
          } catch {
            // Ignore transient race states
          }
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            await room.track({
              user_id: currentUser.id,
              name: currentUser.display_name,
              avatar_url: currentUser.avatar_url,
              joined_at: new Date().toISOString(),
            });
          }
        });

      channelRef.current = room;
    }

    const pcs = pcsRef.current;
    void startCallRoom();

    return () => {
      active = false;
      for (const pc of pcs.values()) {
        pc.close();
      }
      pcs.clear();
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
      }
      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [
    currentUser.id,
    currentUser.display_name,
    currentUser.avatar_url,
    cleanupPeer,
    ensurePeerConnection,
    initiateOffer,
    sendSignal,
  ]);

  function toggleMic() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    setMicMuted(next);
  }

  function toggleCam() {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
    setCamOff(next);
  }

  async function flipCamera() {
    const nextFacing = facingMode === "user" ? "environment" : "user";
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
        audio: false,
      });
      const newVideoTrack = nextStream.getVideoTracks()[0];
      if (!newVideoTrack) return;

      const curStream = localStreamRef.current;
      if (curStream) {
        const oldVideo = curStream.getVideoTracks()[0];
        if (oldVideo) {
          curStream.removeTrack(oldVideo);
          oldVideo.stop();
        }
        curStream.addTrack(newVideoTrack);
      } else {
        localStreamRef.current = nextStream;
      }

      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }

      // Replace video sender track on all active peers
      for (const pc of pcsRef.current.values()) {
        const sender = pc
          .getSenders()
          .find((s) => s.track && s.track.kind === "video");
        if (sender) {
          await sender.replaceTrack(newVideoTrack);
        }
      }

      setFacingMode(nextFacing);
      setCamOff(false);
    } catch {
      setMediaNotice("Unable to switch camera on this device.");
    }
  }

  const remoteParticipantsWithoutStream = participants.filter(
    (p) =>
      p.user_id !== currentUser.id &&
      !remoteStreams.some((rs) => rs.userId === p.user_id)
  );

  return (
    <div className="fixed inset-0 z-[1200] bg-slate-950 text-white flex flex-col">
      {/* Call Header */}
      <div className="flex items-center justify-between px-4 py-3 pt-safe bg-slate-900/90 border-b border-white/10">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
            <Video className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">Batch Live Video Call</h3>
            <p className="text-[11px] text-emerald-300 flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <Users className="h-3 w-3" /> {participants.length || 1} in call
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={flipCamera}
          className="inline-flex items-center gap-1 rounded-full bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[11px] font-semibold"
          title="Switch front/back camera"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Flip
        </button>
      </div>

      {mediaNotice && (
        <div className="bg-amber-500/20 border-b border-amber-400/30 px-4 py-2 text-[11px] text-amber-200 text-center">
          {mediaNotice}
        </div>
      )}

      {/* Video Grid */}
      <div className="flex-1 overflow-y-auto p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 content-center">
        {/* Remote Video Streams */}
        {remoteStreams.map((peer) => (
          <RemoteVideoTile
            key={peer.userId}
            peer={peer}
            profile={profilesById[peer.userId]}
          />
        ))}

        {/* Connecting / Audio-only Peers */}
        {remoteParticipantsWithoutStream.map((p) => (
          <div
            key={p.user_id}
            className="rounded-3xl bg-slate-900 border border-white/10 aspect-[3/4] sm:aspect-video flex flex-col items-center justify-center p-4"
          >
            {p.avatar_url ? (
              <img
                src={p.avatar_url}
                alt={p.name}
                className="h-16 w-16 rounded-full object-cover border-2 border-emerald-400 mb-2"
              />
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-600 text-lg font-bold mb-2">
                {p.name.slice(0, 2).toUpperCase()}
              </div>
            )}
            <p className="text-sm font-bold">{p.name}</p>
            <p className="text-[11px] text-slate-400 mt-0.5">Connecting...</p>
          </div>
        ))}

        {/* Self Preview Card */}
        <div className="relative overflow-hidden rounded-3xl bg-slate-900 border border-emerald-400/40 aspect-[3/4] sm:aspect-video flex items-center justify-center">
          <video
            ref={localVideoRef}
            autoPlay
            muted
            playsInline
            className={`h-full w-full object-cover ${
              facingMode === "user" ? "-scale-x-100" : ""
            } ${camOff ? "hidden" : ""}`}
          />
          {camOff && (
            <div className="flex flex-col items-center justify-center text-slate-300">
              <Camera className="h-8 w-8 mb-1 text-slate-500" />
              <span className="text-xs font-semibold">Camera Off</span>
            </div>
          )}
          <div className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold">
            <span>You ({currentUser.display_name})</span>
            {micMuted && <MicOff className="h-3 w-3 text-rose-400" />}
          </div>
        </div>

        {remoteStreams.length === 0 &&
          remoteParticipantsWithoutStream.length === 0 && (
            <div className="rounded-3xl bg-white/5 border border-white/10 p-5 text-center flex flex-col items-center justify-center">
              <Video className="h-8 w-8 text-emerald-400 mb-2" />
              <p className="text-sm font-bold">Waiting for batchmates...</p>
              <p className="text-xs text-slate-400 mt-1 max-w-xs">
                Anyone in Batch Group Chat sees the live Join Call banner at the top and can hop right in.
              </p>
            </div>
          )}
      </div>

      {/* Bottom Controls */}
      <div className="px-4 py-4 pb-safe bg-slate-900/95 border-t border-white/10 flex items-center justify-center gap-4">
        <button
          type="button"
          onClick={toggleMic}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95 ${
            micMuted ? "bg-rose-600 text-white" : "bg-white/15 text-white hover:bg-white/25"
          }`}
          title={micMuted ? "Unmute mic" : "Mute mic"}
        >
          {micMuted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        <button
          type="button"
          onClick={toggleCam}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition active:scale-95 ${
            camOff ? "bg-rose-600 text-white" : "bg-white/15 text-white hover:bg-white/25"
          }`}
          title={camOff ? "Turn camera on" : "Turn camera off"}
        >
          {camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
        </button>

        <button
          type="button"
          onClick={onClose}
          className="flex h-12 px-6 items-center justify-center gap-2 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-lg active:scale-95 transition"
        >
          <PhoneOff className="h-4 w-4" /> Leave Call
        </button>
      </div>
    </div>
  );
}
