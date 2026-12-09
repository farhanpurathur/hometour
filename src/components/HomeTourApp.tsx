"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Camera,
  Home as HomeIcon,
  Map as MapIcon,
  MessageCircle,
  Shield,
  User as UserIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import type {
  Car,
  CarLocation,
  ChatMessage,
  ChatReaction,
  LocationRequest,
  MenuItem,
  PhotoItem,
  Profile,
  Stop,
  StopHost,
  TripSettings,
} from "@/lib/types";
import { HomeTab } from "@/components/HomeTab";
import { MapTab } from "@/components/MapTab";
import { ChatTab } from "@/components/ChatTab";
import { UploadTab } from "@/components/UploadTab";
import { ProfileTab } from "@/components/ProfileTab";
import { AdminTab } from "@/components/AdminTab";
import { AiAssistantDrawer } from "@/components/AiAssistantDrawer";
import { usePersistentGps } from "@/lib/use-persistent-gps";
import { optimizeCloudinaryImageUrl } from "@/lib/cloudinary-client";

type TabKey = "home" | "map" | "chat" | "upload" | "profile" | "admin";

export interface InitialAppData {
  currentUser: Profile;
  profiles: Profile[];
  stops: Stop[];
  stopHosts: StopHost[];
  menuItems: MenuItem[];
  photos: PhotoItem[];
  cars: Car[];
  carLocations: CarLocation[];
  locationRequests: LocationRequest[];
  messages: ChatMessage[];
  reactions: ChatReaction[];
  settings: TripSettings;
}

export function HomeTourApp({ initial }: { initial: InitialAppData }) {
  const [activeTab, setActiveTab] = useState<TabKey>("home");
  const [profiles, setProfiles] = useState<Profile[]>(initial.profiles);
  const [stops, setStops] = useState<Stop[]>(initial.stops);
  const [stopHosts, setStopHosts] = useState<StopHost[]>(initial.stopHosts);
  const [menuItems, setMenuItems] = useState<MenuItem[]>(initial.menuItems);
  const [photos, setPhotos] = useState<PhotoItem[]>(initial.photos);
  const [cars, setCars] = useState<Car[]>(initial.cars);
  const [carLocationsList, setCarLocationsList] = useState<CarLocation[]>(
    initial.carLocations
  );
  const [locationRequests, setLocationRequests] = useState<LocationRequest[]>(
    initial.locationRequests
  );
  const [messages, setMessages] = useState<ChatMessage[]>(initial.messages);
  const [reactions, setReactions] = useState<ChatReaction[]>(initial.reactions);
  const [settings, setSettings] = useState<TripSettings>(initial.settings);
  const [unreadChat, setUnreadChat] = useState(0);
  const [adminMaximized, setAdminMaximized] = useState(false);
  const [mapFocusCarId, setMapFocusCarId] = useState<string | null>(null);
  const [mapTargetStopId, setMapTargetStopId] = useState<string | null>(null);

  const handleOpenRealMap = useCallback(
    (opts?: { carId?: string; stopId?: string }) => {
      if (opts?.carId !== undefined) setMapFocusCarId(opts.carId || null);
      if (opts?.stopId !== undefined) setMapTargetStopId(opts.stopId || null);
      setActiveTab("map");
    },
    []
  );

  const handleCarLocationUpdated = useCallback((row: CarLocation) => {
    setCarLocationsList((prev) => {
      const idx = prev.findIndex((c) => c.car_id === row.car_id);
      if (idx === -1) return [...prev, row];
      const next = [...prev];
      next[idx] = row;
      return next;
    });
  }, []);

  const currentUser = useMemo(
    () =>
      profiles.find((p) => p.id === initial.currentUser.id) ??
      initial.currentUser,
    [profiles, initial.currentUser]
  );

  const carLocationsMap = useMemo(
    () => Object.fromEntries(carLocationsList.map((l) => [l.car_id, l])),
    [carLocationsList]
  );

  const myHeadCar = useMemo(
    () => cars.find((c) => c.head_user_id === currentUser.id) || null,
    [cars, currentUser.id]
  );

  const { carGps, personalGps } = usePersistentGps({
    userId: currentUser.id,
    myHeadCar,
    initialCarLocation: myHeadCar ? carLocationsMap[myHeadCar.id] : undefined,
    onCarLocationUpdated: handleCarLocationUpdated,
  });

  const myLocationRequests = useMemo(
    () => locationRequests.filter((r) => r.user_id === currentUser.id),
    [locationRequests, currentUser.id]
  );

  const pendingLocCount = useMemo(
    () => locationRequests.filter((r) => r.status === "pending").length,
    [locationRequests]
  );

  const handleMessageUpsert = useCallback((msg: ChatMessage) => {
    setMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === msg.id);
      if (idx === -1) return [...prev, msg];
      const next = [...prev];
      next[idx] = msg;
      return next;
    });
  }, []);

  const handlePrependOlderMessages = useCallback((older: ChatMessage[]) => {
    if (older.length === 0) return;
    setMessages((prev) => {
      const seen = new Set(prev.map((m) => m.id));
      const uniqueOlder = older.filter((m) => !seen.has(m.id));
      return [...uniqueOlder, ...prev];
    });
  }, []);

  const handleReactionUpsert = useCallback((reaction: ChatReaction) => {
    setReactions((prev) =>
      prev.some((r) => r.id === reaction.id) ? prev : [...prev, reaction]
    );
  }, []);

  const handleReactionRemove = useCallback((reactionId: string) => {
    setReactions((prev) => prev.filter((r) => r.id !== reactionId));
  }, []);

  const handlePhotoAdded = useCallback((photo: PhotoItem) => {
    setPhotos((prev) =>
      prev.some((p) => p.id === photo.id) ? prev : [photo, ...prev]
    );
  }, []);

  const handlePhotoRemoved = useCallback((photoId: string) => {
    setPhotos((prev) => prev.filter((p) => p.id !== photoId));
  }, []);

  const refreshSchedule = useCallback(async () => {
    const supabase = createClient();
    const [sRes, shRes, mRes, tsRes] = await Promise.all([
      supabase
        .from("stops")
        .select("*")
        .order("day_number")
        .order("sort_order"),
      supabase.from("stop_hosts").select("*"),
      supabase.from("menu_items").select("*").order("sort_order"),
      supabase.from("trip_settings").select("*").eq("id", 1).single(),
    ]);
    if (sRes.data) setStops(sRes.data);
    if (shRes.data) setStopHosts(shRes.data);
    if (mRes.data) setMenuItems(mRes.data);
    if (tsRes.data) setSettings(tsRes.data);
  }, []);

  const refreshUsersAndRequests = useCallback(async () => {
    const supabase = createClient();
    const [pRes, lrRes] = await Promise.all([
      supabase.from("profiles").select("*").order("display_name"),
      supabase
        .from("location_requests")
        .select("*")
        .order("created_at", { ascending: false }),
    ]);
    if (pRes.data) setProfiles(pRes.data);
    if (lrRes.data) setLocationRequests(lrRes.data);
  }, []);

  const refreshCars = useCallback(async () => {
    const supabase = createClient();
    const [cRes, clRes] = await Promise.all([
      supabase.from("cars").select("*").order("name"),
      supabase.from("car_locations").select("*"),
    ]);
    if (cRes.data) setCars(cRes.data);
    if (clRes.data) setCarLocationsList(clRes.data);
  }, []);

  const refreshPhotos = useCallback(async () => {
    const supabase = createClient();
    const { data } = await supabase
      .from("photos")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(120);
    if (data) setPhotos(data);
  }, []);

  const refreshChat = useCallback(async () => {
    const supabase = createClient();
    const [cmRes, crRes] = await Promise.all([
      supabase
        .from("chat_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(80),
      supabase.from("chat_reactions").select("*"),
    ]);
    if (cmRes.data) setMessages(cmRes.data.slice().reverse());
    if (crRes.data) setReactions(crRes.data);
  }, []);

  const refreshAll = useCallback(async () => {
    const supabase = createClient();
    const [
      pRes,
      sRes,
      shRes,
      mRes,
      phRes,
      cRes,
      clRes,
      lrRes,
      cmRes,
      crRes,
      tsRes,
    ] = await Promise.all([
      supabase.from("profiles").select("*").order("display_name"),
      supabase
        .from("stops")
        .select("*")
        .order("day_number")
        .order("sort_order"),
      supabase.from("stop_hosts").select("*"),
      supabase.from("menu_items").select("*").order("sort_order"),
      supabase
        .from("photos")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(120),
      supabase.from("cars").select("*").order("name"),
      supabase.from("car_locations").select("*"),
      supabase
        .from("location_requests")
        .select("*")
        .order("created_at", { ascending: false }),
      supabase
        .from("chat_messages")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(80),
      supabase.from("chat_reactions").select("*"),
      supabase.from("trip_settings").select("*").eq("id", 1).single(),
    ]);

    if (pRes.data) setProfiles(pRes.data);
    if (sRes.data) setStops(sRes.data);
    if (shRes.data) setStopHosts(shRes.data);
    if (mRes.data) setMenuItems(mRes.data);
    if (phRes.data) setPhotos(phRes.data);
    if (cRes.data) setCars(cRes.data);
    if (clRes.data) setCarLocationsList(clRes.data);
    if (lrRes.data) setLocationRequests(lrRes.data);
    if (cmRes.data) setMessages(cmRes.data.slice().reverse());
    if (crRes.data) setReactions(crRes.data);
    if (tsRes.data) setSettings(tsRes.data);
  }, []);

  // Supabase Realtime sync for live GPS, group chat, schedule & approvals
  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel("hometour-live-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "car_locations" },
        (payload) => {
          if (payload.eventType === "DELETE") {
            const old = payload.old as { car_id?: string };
            if (!old?.car_id) return;
            setCarLocationsList((prev) =>
              prev.filter((c) => c.car_id !== old.car_id)
            );
            return;
          }
          const row = payload.new as CarLocation;
          if (!row?.car_id) return;
          setCarLocationsList((prev) => {
            const idx = prev.findIndex((c) => c.car_id === row.car_id);
            if (idx === -1) return [...prev, row];
            const next = [...prev];
            next[idx] = row;
            return next;
          });
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_messages" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const msg = payload.new as ChatMessage;
            setMessages((prev) =>
              prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
            );
            if (msg.sender_id !== currentUser.id) {
              setUnreadChat((c) => (activeTab === "chat" ? 0 : c + 1));
            }
          } else if (payload.eventType === "UPDATE") {
            const msg = payload.new as ChatMessage;
            setMessages((prev) =>
              prev.map((m) => (m.id === msg.id ? msg : m))
            );
          } else if (payload.eventType === "DELETE") {
            const old = payload.old as { id: string };
            setMessages((prev) => prev.filter((m) => m.id !== old.id));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "chat_reactions" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            const r = payload.new as ChatReaction;
            if (r?.id) handleReactionUpsert(r);
          } else if (payload.eventType === "DELETE") {
            const old = payload.old as { id?: string };
            if (old?.id) handleReactionRemove(old.id);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "stops" },
        () => refreshSchedule()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "location_requests" },
        () => refreshUsersAndRequests()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "cars" },
        () => refreshCars()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "profiles" },
        () => refreshUsersAndRequests()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "stop_hosts" },
        () => refreshSchedule()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "menu_items" },
        () => refreshSchedule()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trip_settings" },
        () => refreshSchedule()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "photos" },
        (payload) => {
          if (payload.eventType === "INSERT") {
            handlePhotoAdded(payload.new as PhotoItem);
          } else if (payload.eventType === "DELETE") {
            const old = payload.old as { id?: string };
            if (old?.id) handlePhotoRemoved(old.id);
          } else {
            refreshPhotos();
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [
    activeTab,
    currentUser.id,
    handlePhotoAdded,
    handlePhotoRemoved,
    handleReactionRemove,
    handleReactionUpsert,
    refreshCars,
    refreshPhotos,
    refreshSchedule,
    refreshUsersAndRequests,
  ]);



  const liveCarsCount = carLocationsList.filter(
    (l) => l.is_tracking && l.lat != null
  ).length;

  const navItems: Array<{
    key: TabKey;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { key: "home", label: "Home", icon: <HomeIcon className="h-5 w-5" /> },
    { key: "map", label: "Map", icon: <MapIcon className="h-5 w-5" /> },
    {
      key: "chat",
      label: "Chat",
      icon: <MessageCircle className="h-5 w-5" />,
      badge: unreadChat,
    },
    { key: "upload", label: "Upload", icon: <Camera className="h-5 w-5" /> },
    {
      key: "profile",
      label: "Profile",
      icon: <UserIcon className="h-5 w-5" />,
    },
  ];

  if (currentUser.role === "admin") {
    navItems.push({
      key: "admin",
      label: "Admin",
      icon: <Shield className="h-5 w-5" />,
      badge: pendingLocCount,
    });
  }

  return (
    <div className="min-h-dvh bg-slate-50 flex flex-col">
      {/* Top Mobile Header */}
      <header className="sticky top-0 z-[500] bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 text-white px-4 py-3 pt-safe shadow-md border-b border-white/10">
        <div className="mx-auto max-w-2xl flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight truncate">
                {settings.app_name || "Home Tour"}
              </h1>
              {liveCarsCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  {liveCarsCount} Live
                </span>
              )}
              {(carGps.tracking || personalGps.myGpsActive) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse" />
                  GPS On
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {settings.batch_name} • Hi, {currentUser.display_name}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab("profile")}
            className="shrink-0"
          >
            {currentUser.avatar_url ? (
              <img
                src={optimizeCloudinaryImageUrl(currentUser.avatar_url, 120)}
                alt={currentUser.display_name}
                className="h-9 w-9 rounded-full object-cover border-2 border-emerald-400"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
                {currentUser.display_name.slice(0, 2).toUpperCase()}
              </div>
            )}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 mx-auto w-full px-3.5 pt-3.5 pb-24 transition-[max-width] duration-300 ${
          activeTab === "admin" && adminMaximized ? "max-w-5xl" : "max-w-2xl"
        }`}
      >
        {activeTab === "home" && (
          <HomeTab
            currentUser={currentUser}
            profiles={profiles}
            stops={stops}
            stopHosts={stopHosts}
            menuItems={menuItems}
            photos={photos}
            cars={cars}
            carLocations={carLocationsMap}
            settings={settings}
            carGps={carGps}
            onOpenRealMap={handleOpenRealMap}
          />
        )}

        {activeTab === "map" && (
          <MapTab
            profiles={profiles}
            stops={stops}
            stopHosts={stopHosts}
            cars={cars}
            carLocations={carLocationsMap}
            settings={settings}
            initialFocusedCarId={mapFocusCarId}
            initialTargetStopId={mapTargetStopId}
            personalGps={personalGps}
          />
        )}

        {activeTab === "chat" && (
          <ChatTab
            currentUser={currentUser}
            profiles={profiles}
            messages={messages}
            reactions={reactions}
            onRefresh={refreshChat}
            onMessageUpsert={handleMessageUpsert}
            onPrependOlderMessages={handlePrependOlderMessages}
            onReactionUpsert={handleReactionUpsert}
            onReactionRemove={handleReactionRemove}
          />
        )}

        {activeTab === "upload" && (
          <UploadTab
            currentUser={currentUser}
            profiles={profiles}
            stopHosts={stopHosts}
            photos={photos}
            onRefresh={refreshPhotos}
            onPhotoAdded={handlePhotoAdded}
            onPhotoRemoved={handlePhotoRemoved}
          />
        )}

        {activeTab === "profile" && (
          <ProfileTab
            currentUser={currentUser}
            cars={cars}
            myLocationRequests={myLocationRequests}
            onRefresh={refreshUsersAndRequests}
          />
        )}

        {activeTab === "admin" && currentUser.role === "admin" && (
          <AdminTab
            currentUser={currentUser}
            profiles={profiles}
            stops={stops}
            stopHosts={stopHosts}
            menuItems={menuItems}
            cars={cars}
            carLocations={carLocationsMap}
            locationRequests={locationRequests}
            settings={settings}
            isMaximized={adminMaximized}
            onToggleMaximize={() => setAdminMaximized((v) => !v)}
            onRefresh={refreshAll}
          />
        )}
      </main>

      {/* Floating AI Assistant */}
      <AiAssistantDrawer role={currentUser.role} onDataMutated={refreshAll} />

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-[700] bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe">
        <div className="mx-auto max-w-2xl flex items-center justify-around px-1 py-1.5">
          {navItems.map((item) => {
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  setActiveTab(item.key);
                  if (item.key === "chat") setUnreadChat(0);
                }}
                className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition ${
                  active ? "text-slate-950" : "text-slate-400 hover:text-slate-600"
                }`}
              >
                <div
                  className={`relative flex h-8 w-10 items-center justify-center rounded-full transition ${
                    active ? "bg-slate-950 text-white shadow-xs" : ""
                  }`}
                >
                  {item.icon}
                  {item.badge ? (
                    <span className="absolute -top-1 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                <span className="text-[10px] font-semibold">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}