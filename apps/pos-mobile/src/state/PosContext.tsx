import type { MetodeBayar, SumberBayar } from "@kopdes/shared/enums";
import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  PosApiAuthError,
  changePosPassword,
  fetchPosProfile,
  loginOnline,
  logoutPos,
  updatePosProfile,
} from "../auth/apiAuth";
import { PosAuthStorage, createExpoSecureStoreAdapter } from "../auth/offlineAuth";
import { POS_CONFIG } from "../config";
import type { PosDrizzleDb } from "../db/adapter";
import { getLocalPosDb } from "../db/client";
import {
  type AttachedPhotoInput,
  type SavePembelianLineInput,
  closeShiftOffline,
  enqueuePembelianPhoto,
  evaluateCart,
  findBarangByBarcodeOrSku,
  getActiveShift,
  getKopdesProfile,
  getPembelianDetail,
  getPenjualanDetail,
  listActivePromos,
  listBarang,
  listOpnameHistory,
  listOutbox,
  listPemasok,
  listPembelian,
  listPenjualan,
  listPhotoQueue,
  listShifts,
  listSyncedPhotoLocalUris,
  openShiftOffline,
  retryAllFailedOutbox,
  retryOutboxItem,
  retryPhotoItem,
  saveOpnameOffline,
  savePembelianOffline,
  savePenjualanOffline,
  voidPenjualanOffline,
} from "../db/repository";
import { ThermalPrinterManager } from "../printer/index";
import { checkFreeDiskSpace, cleanupSyncedPhotoCache } from "../sync/storageGuard";
import { type SyncBatchRunReport, SyncWorker } from "../sync/worker";
import type {
  CartRawItem,
  CartSummary,
  DiskStatus,
  LocalBarang,
  LocalKopdesProfile,
  LocalPemasok,
  LocalPembelian,
  LocalPenjualan,
  LocalPromoBarang,
  LocalSesiKasir,
  LocalStokOpname,
  PhotoUploadQueueRow,
  PosRoute,
  PosUserSession,
  SyncOutboxRow,
  SyncStatusSnapshot,
  ThermalPrinterDevice,
} from "../types";

export interface PosToast {
  id: number;
  tone: "success" | "warning" | "danger" | "info";
  message: string;
}

interface PosContextValue {
  ready: boolean;
  route: PosRoute;
  navigate: (next: PosRoute) => void;
  session: PosUserSession | null;
  apiBaseUrl: string;
  updateApiBaseUrl: (url: string) => Promise<void>;
  savedKodePerangkat: string;
  cachedOfflineInfo: {
    username: string;
    nama: string;
    kopdesNama: string;
    kodePerangkat: string;
    isValid: boolean;
    remainingHours: number;
  } | null;

  // Auth actions
  login: (params: {
    username: string;
    password: string;
    kodePerangkat: string;
    apiBaseUrl?: string;
  }) => Promise<{ ok: boolean; isOffline: boolean; message?: string; retryAfterSeconds?: number }>;
  relogin: (password: string) => Promise<{ ok: boolean; message?: string }>;
  logout: () => Promise<void>;
  updateProfile: (params: { nama: string; noHp: string | null }) => Promise<PosUserSession>;
  refreshProfile: () => Promise<void>;
  changePassword: (passwordLama: string, passwordBaru: string) => Promise<void>;
  reloginModalOpen: boolean;
  dismissReloginModal: () => void;

  // Navigation Sidebar state
  sidebarCollapsed: boolean;
  toggleSidebarCollapsed: () => void;

  // Shift
  activeShift: LocalSesiKasir | null;
  shifts: LocalSesiKasir[];
  openShiftModalOpen: boolean;
  setOpenShiftModalOpen: (open: boolean) => void;
  openShift: (modalAwal: number, catatan?: string) => void;
  closeShift: (kasAktual: number, catatan?: string) => LocalSesiKasir;

  // Master & Local Data
  kopdesProfile: LocalKopdesProfile | null;
  barangList: LocalBarang[];
  promoList: LocalPromoBarang[];
  pemasokList: LocalPemasok[];
  penjualanList: LocalPenjualan[];
  pembelianList: LocalPembelian[];
  opnameList: LocalStokOpname[];
  outboxList: SyncOutboxRow[];
  photoQueueList: PhotoUploadQueueRow[];
  getPenjualanById: (id: string) => LocalPenjualan | null;
  getPembelianById: (id: string) => LocalPembelian | null;
  findByCode: (code: string) => LocalBarang | null;
  refreshLocalData: () => void;

  // Cart (POS-02, POS-03, POS-04, POS-05)
  cartRaw: CartRawItem[];
  cart: CartSummary;
  addToCart: (barangId: string, delta?: number) => void;
  setCartQty: (barangId: string, qty: number) => void;
  removeFromCart: (barangId: string) => void;
  clearCart: () => void;
  applyPriceOverride: (barangId: string, hargaBaru: number, alasan: string) => void;
  clearPriceOverride: (barangId: string) => void;
  prefilledCash: number | null;
  setPrefilledCash: (amount: number | null) => void;

  // Completed Receipt (POS-06)
  lastCompletedSale: LocalPenjualan | null;
  lastSaveDurationMs: number | null;
  completeSale: (params: {
    metodeBayar: MetodeBayar;
    uangDiterima: number;
    referensiPembayaran?: string | null;
    allowNegativeStock?: boolean;
    negativeStockReason?: string | null;
    clientTransactionId?: string;
  }) => Promise<LocalPenjualan>;
  voidSale: (transaksiId: string, alasan: string) => Promise<LocalPenjualan>;

  // Pembelian / Barang Masuk (POS-07, POS-08)
  createPembelian: (params: {
    pemasokId: string;
    nomorNotaPemasok?: string | null;
    sumberBayar: SumberBayar;
    catatan?: string | null;
    items: readonly SavePembelianLineInput[];
    photo?: AttachedPhotoInput | null;
  }) => Promise<{ pembelian: LocalPembelian; marginAlertCount: number }>;
  attachPembelianPhoto: (pembelianId: string, photo: AttachedPhotoInput) => void;
  selectedPembelianId: string | null;
  setSelectedPembelianId: (id: string | null) => void;

  // Opname (POS-09)
  recordOpname: (barangId: string, stokFisik: number, alasan: string) => LocalStokOpname;

  // Sync & Disk Guard (POS-11, EI-UI-05)
  syncStatus: SyncStatusSnapshot;
  diskStatus: DiskStatus;
  triggerSync: (opts?: {
    forceFullMaster?: boolean;
    pullMasterOnly?: boolean;
  }) => Promise<SyncBatchRunReport>;
  retryOutboxSeq: (seq: number) => Promise<void>;
  retryAllFailed: () => Promise<void>;
  retryPhotoId: (id: string) => Promise<void>;
  cleanPhotoCache: () => Promise<number>;
  refreshDiskStatus: () => Promise<DiskStatus>;

  // Printer (POS-06, POS-12, POS-13)
  printer: ThermalPrinterManager;
  connectedPrinter: ThermalPrinterDevice | null;
  connectPrinter: (device: ThermalPrinterDevice) => Promise<void>;
  disconnectPrinter: () => Promise<void>;

  // Toast
  toast: PosToast | null;
  showToast: (tone: PosToast["tone"], message: string) => void;
}

const PosContext = createContext<PosContextValue | null>(null);

export function PosStoreProvider({ children }: { children: ReactNode }) {
  const dbRef = useRef<PosDrizzleDb | null>(null);
  const storageRef = useRef<PosAuthStorage | null>(null);
  const workerRef = useRef<SyncWorker | null>(null);
  const printerRef = useRef<ThermalPrinterManager>(new ThermalPrinterManager());
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<PosRoute>("POS-01");
  const [session, setSession] = useState<PosUserSession | null>(null);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(POS_CONFIG.defaultApiBaseUrl);
  const [savedKodePerangkat, setSavedKodePerangkat] = useState<string>("TAB01");
  const [cachedOfflineInfo, setCachedOfflineInfo] =
    useState<PosContextValue["cachedOfflineInfo"]>(null);
  const [reloginModalOpen, setReloginModalOpen] = useState(false);
  const [openShiftModalOpen, setOpenShiftModalOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  const [kopdesProfile, setKopdesProfile] = useState<LocalKopdesProfile | null>(null);
  const [barangList, setBarangList] = useState<LocalBarang[]>([]);
  const [promoList, setPromoList] = useState<LocalPromoBarang[]>([]);
  const [pemasokList, setPemasokList] = useState<LocalPemasok[]>([]);
  const [activeShift, setActiveShift] = useState<LocalSesiKasir | null>(null);
  const [shifts, setShifts] = useState<LocalSesiKasir[]>([]);
  const [penjualanList, setPenjualanList] = useState<LocalPenjualan[]>([]);
  const [pembelianList, setPembelianList] = useState<LocalPembelian[]>([]);
  const [opnameList, setOpnameList] = useState<LocalStokOpname[]>([]);
  const [outboxList, setOutboxList] = useState<SyncOutboxRow[]>([]);
  const [photoQueueList, setPhotoQueueList] = useState<PhotoUploadQueueRow[]>([]);

  const [cartRaw, setCartRaw] = useState<CartRawItem[]>([]);
  const [prefilledCash, setPrefilledCash] = useState<number | null>(null);
  const [lastCompletedSale, setLastCompletedSale] = useState<LocalPenjualan | null>(null);
  const [lastSaveDurationMs, setLastSaveDurationMs] = useState<number | null>(null);
  const [selectedPembelianId, setSelectedPembelianId] = useState<string | null>(null);

  const [syncStatus, setSyncStatus] = useState<SyncStatusSnapshot>({
    isOnline: true,
    isSyncing: false,
    progressCurrent: 0,
    progressTotal: 0,
    pendingOutboxCount: 0,
    failedOutboxCount: 0,
    pendingPhotoCount: 0,
    failedPhotoCount: 0,
    lastSyncAt: null,
    lastError: null,
    requiresRelogin: false,
  });

  const [diskStatus, setDiskStatus] = useState<DiskStatus>({
    freeBytes: null,
    freeMb: null,
    level: "OK",
    message: null,
  });

  const [connectedPrinter, setConnectedPrinter] = useState<ThermalPrinterDevice | null>(null);
  const [toast, setToast] = useState<PosToast | null>(null);

  const showToast = useCallback((tone: PosToast["tone"], message: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), tone, message });
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  }, []);

  const refreshLocalData = useCallback(() => {
    const db = dbRef.current;
    if (!db) return;
    setKopdesProfile(getKopdesProfile(db));
    setBarangList(listBarang(db, true));
    setPromoList(listActivePromos(db));
    setPemasokList(listPemasok(db, true));
    setActiveShift(getActiveShift(db));
    setShifts(listShifts(db));
    setPenjualanList(listPenjualan(db));
    setPembelianList(listPembelian(db));
    setOpnameList(listOpnameHistory(db));
    setOutboxList(listOutbox(db));
    setPhotoQueueList(listPhotoQueue(db));
    workerRef.current?.emitStatus();
  }, []);

  const refreshDiskStatus = useCallback(async () => {
    const st = await checkFreeDiskSpace();
    setDiskStatus(st);
    return st;
  }, []);

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      const db = getLocalPosDb();
      const storage = new PosAuthStorage(createExpoSecureStoreAdapter());
      dbRef.current = db;
      storageRef.current = storage;

      const worker = new SyncWorker({
        db,
        storage,
        onStatusChange: (snap) => {
          if (mounted) setSyncStatus(snap);
        },
        onReloginRequired: () => {
          if (mounted) setReloginModalOpen(true);
        },
        onDataUpdated: () => {
          if (mounted) refreshLocalData();
        },
      });
      workerRef.current = worker;

      const [savedUrl, savedKode, activeSess, offlineInfo, savedPrinterRaw, disk] =
        await Promise.all([
          storage.getApiBaseUrl(),
          storage.getSavedKodePerangkat(),
          storage.getActiveSession(),
          storage.getCachedOfflineInfo(),
          storage.getSavedPrinterJson(),
          checkFreeDiskSpace(),
        ]);

      if (!mounted) return;
      setApiBaseUrl(savedUrl);
      setSavedKodePerangkat(savedKode);
      setCachedOfflineInfo(offlineInfo);
      setDiskStatus(disk);

      if (savedPrinterRaw) {
        try {
          const savedDev = JSON.parse(savedPrinterRaw) as ThermalPrinterDevice;
          if (savedDev.type === "SIMULATOR") {
            const dev = await printerRef.current.connect(savedDev);
            if (mounted) setConnectedPrinter(dev);
          }
        } catch {
          // Abaikan printer gagal auto-reconnect saat startup
        }
      }

      refreshLocalData();
      await worker.start();

      if (activeSess) {
        setSession(activeSess);
        setRoute("POS-02");
        if (!getActiveShift(db)) {
          setOpenShiftModalOpen(true);
        }
        void worker.syncNow();
      } else {
        setRoute("POS-01");
      }

      setReady(true);
    }

    void bootstrap();
    return () => {
      mounted = false;
      workerRef.current?.stop();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [refreshLocalData]);

  const navigate = useCallback((next: PosRoute) => {
    setRoute(next);
  }, []);

  const updateApiBaseUrl = useCallback(async (url: string) => {
    const clean = url.trim().replace(/\/+$/, "");
    if (!clean) return;
    await storageRef.current?.setApiBaseUrl(clean);
    setApiBaseUrl(clean);
  }, []);

  const login = useCallback<PosContextValue["login"]>(
    async ({ username, password, kodePerangkat, apiBaseUrl: overrideUrl }) => {
      const storage = storageRef.current;
      const db = dbRef.current;
      const worker = workerRef.current;
      if (!storage || !db || !worker) {
        return { ok: false, isOffline: false, message: "Aplikasi belum siap. Coba sesaat lagi." };
      }

      const targetUrl = (overrideUrl?.trim() || apiBaseUrl).replace(/\/+$/, "");
      if (overrideUrl?.trim()) {
        await storage.setApiBaseUrl(targetUrl);
        setApiBaseUrl(targetUrl);
      }
      const kode = kodePerangkat.trim().toUpperCase() || "TAB01";
      await storage.setSavedKodePerangkat(kode);
      setSavedKodePerangkat(kode);

      const currentlyOnline = worker.getSnapshot().isOnline;
      if (currentlyOnline) {
        try {
          const res = await loginOnline({
            baseUrl: targetUrl,
            username,
            password,
            kodePerangkat: kode,
            storage,
          });
          setSession(res.session);
          setCachedOfflineInfo(await storage.getCachedOfflineInfo());
          worker.clearReloginFlag();
          setReloginModalOpen(false);
          setRoute("POS-02");

          // Pull master-delta segera setelah login online
          await worker.syncNow();
          refreshLocalData();

          if (!getActiveShift(db)) {
            setOpenShiftModalOpen(true);
          }
          showToast("success", `Selamat bertugas, ${res.session.nama}!`);
          return { ok: true, isOffline: false };
        } catch (err) {
          if (err instanceof PosApiAuthError && !err.isNetworkError) {
            return {
              ok: false,
              isOffline: false,
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
            };
          }
          // Jika network error, fallback ke verifikasi offline grace period 72 jam!
        }
      }

      const offlineCheck = await storage.verifyOfflineLogin(username, password);
      if (!offlineCheck.ok) {
        return { ok: false, isOffline: true, message: offlineCheck.message };
      }

      setSession(offlineCheck.session);
      setCachedOfflineInfo(await storage.getCachedOfflineInfo());
      setRoute("POS-02");
      refreshLocalData();
      if (!getActiveShift(db)) {
        setOpenShiftModalOpen(true);
      }
      showToast(
        "warning",
        `Masuk mode offline (sisa masa tenggang ${offlineCheck.remainingHours} jam). Transaksi disimpan lokal.`,
      );
      return { ok: true, isOffline: true };
    },
    [apiBaseUrl, refreshLocalData, showToast],
  );

  const relogin = useCallback<PosContextValue["relogin"]>(
    async (password) => {
      const storage = storageRef.current;
      const worker = workerRef.current;
      if (!storage || !worker || !session) {
        return { ok: false, message: "Sesi aktif tidak ditemukan." };
      }
      try {
        const res = await loginOnline({
          baseUrl: apiBaseUrl,
          username: session.username,
          password,
          kodePerangkat: session.kodePerangkat,
          storage,
        });
        setSession(res.session);
        setCachedOfflineInfo(await storage.getCachedOfflineInfo());
        worker.clearReloginFlag();
        setReloginModalOpen(false);
        showToast("success", "Login ulang berhasil. Melanjutkan sinkronisasi antrean lokal...");
        void worker.syncNow();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : "Gagal login ulang.",
        };
      }
    },
    [apiBaseUrl, session, showToast],
  );

  const logout = useCallback(async () => {
    const storage = storageRef.current;
    if (!storage) return;
    await logoutPos({ baseUrl: apiBaseUrl, storage });
    setSession(null);
    setCartRaw([]);
    setPrefilledCash(null);
    setReloginModalOpen(false);
    setOpenShiftModalOpen(false);
    setCachedOfflineInfo(await storage.getCachedOfflineInfo());
    setRoute("POS-01");
    showToast("info", "Sesi kasir ditutup. Data lokal & antrean sinkron tetap aman.");
  }, [apiBaseUrl, showToast]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => !prev);
  }, []);

  const updateProfile = useCallback<PosContextValue["updateProfile"]>(
    async ({ nama, noHp }) => {
      const storage = storageRef.current;
      if (!storage || !session) throw new Error("Sesi tidak aktif.");
      const updated = await updatePosProfile({
        baseUrl: apiBaseUrl,
        nama,
        noHp,
        session,
        storage,
      });
      setSession(updated);
      setCachedOfflineInfo(await storage.getCachedOfflineInfo());
      showToast("success", "Profil kasir berhasil diperbarui.");
      return updated;
    },
    [apiBaseUrl, session, showToast],
  );

  const refreshProfile = useCallback(async () => {
    const storage = storageRef.current;
    if (!storage || !session) return;
    try {
      const updated = await fetchPosProfile({
        baseUrl: apiBaseUrl,
        session,
        storage,
      });
      setSession(updated);
      setCachedOfflineInfo(await storage.getCachedOfflineInfo());
    } catch {
      // Abaikan saat offline / token belum aktif — tetap gunakan snapshot lokal
    }
  }, [apiBaseUrl, session]);

  const changePassword = useCallback(
    async (passwordLama: string, passwordBaru: string) => {
      const storage = storageRef.current;
      if (!storage || !session) throw new Error("Sesi tidak aktif.");
      await changePosPassword({
        baseUrl: apiBaseUrl,
        passwordLama,
        passwordBaru,
        username: session.username,
        session,
        storage,
      });
      setSession((prev) => (prev ? { ...prev, wajibGantiSandi: false } : null));
      showToast("success", "Kata sandi berhasil diperbarui.");
    },
    [apiBaseUrl, session, showToast],
  );

  const openShift = useCallback(
    (modalAwal: number, catatan?: string) => {
      const db = dbRef.current;
      if (!db || !session) return;
      const shift = openShiftOffline(db, { session, modalAwal, catatan });
      setActiveShift(shift);
      setOpenShiftModalOpen(false);
      refreshLocalData();
      showToast("success", "Shift kasir berhasil dibuka.");
      void workerRef.current?.syncNow();
    },
    [refreshLocalData, session, showToast],
  );

  const closeShift = useCallback(
    (kasAktual: number, catatan?: string) => {
      const db = dbRef.current;
      if (!db || !activeShift) throw new Error("Tidak ada shift aktif untuk ditutup.");
      const closed = closeShiftOffline(db, {
        sesiId: activeShift.id,
        kasAktual,
        catatan,
      });
      refreshLocalData();
      showToast("success", "Shift kasir ditutup & masuk antrean sinkronisasi.");
      void workerRef.current?.syncNow();
      return closed;
    },
    [activeShift, refreshLocalData, showToast],
  );

  const cart = useMemo(
    () =>
      evaluateCart({
        rawItems: cartRaw,
        barangList,
        promoList,
      }),
    [cartRaw, barangList, promoList],
  );

  const addToCart = useCallback((barangId: string, delta = 1) => {
    setCartRaw((prev) => {
      const idx = prev.findIndex((i) => i.barangId === barangId);
      if (idx === -1) {
        if (delta <= 0) return prev;
        return [
          ...prev,
          { barangId, jumlah: delta, isOverride: false, overrideHarga: null, alasanOverride: null },
        ];
      }
      const existing = prev[idx];
      if (!existing) return prev;
      const nextQty = Math.round((existing.jumlah + delta) * 1000) / 1000;
      if (nextQty <= 0) return prev.filter((i) => i.barangId !== barangId);
      const copy = [...prev];
      copy[idx] = { ...existing, jumlah: nextQty };
      return copy;
    });
  }, []);

  const setCartQty = useCallback((barangId: string, qty: number) => {
    const clean = Math.round(qty * 1000) / 1000;
    setCartRaw((prev) => {
      if (clean <= 0) return prev.filter((i) => i.barangId !== barangId);
      const idx = prev.findIndex((i) => i.barangId === barangId);
      if (idx === -1) {
        return [
          ...prev,
          { barangId, jumlah: clean, isOverride: false, overrideHarga: null, alasanOverride: null },
        ];
      }
      const existing = prev[idx];
      if (!existing) return prev;
      const copy = [...prev];
      copy[idx] = { ...existing, jumlah: clean };
      return copy;
    });
  }, []);

  const removeFromCart = useCallback((barangId: string) => {
    setCartRaw((prev) => prev.filter((i) => i.barangId !== barangId));
  }, []);

  const clearCart = useCallback(() => {
    setCartRaw([]);
    setPrefilledCash(null);
  }, []);

  const applyPriceOverride = useCallback(
    (barangId: string, hargaBaru: number, alasan: string) => {
      const target = barangList.find((b) => b.id === barangId);
      if (!target) return;
      if (target.teregulasi) {
        showToast("danger", "Barang HET terkunci resmi dan tidak dapat di-override.");
        return;
      }
      const cleanAlasan = alasan.trim();
      if (cleanAlasan.length < 5) {
        showToast("warning", "Alasan override minimal 5 karakter.");
        return;
      }
      setCartRaw((prev) =>
        prev.map((item) =>
          item.barangId === barangId
            ? {
                ...item,
                isOverride: true,
                overrideHarga: Math.max(0, Math.round(hargaBaru)),
                alasanOverride: cleanAlasan,
              }
            : item,
        ),
      );
      showToast("info", `Harga override diterapkan untuk ${target.nama} (tercatat di audit).`);
    },
    [barangList, showToast],
  );

  const clearPriceOverride = useCallback((barangId: string) => {
    setCartRaw((prev) =>
      prev.map((item) =>
        item.barangId === barangId
          ? { ...item, isOverride: false, overrideHarga: null, alasanOverride: null }
          : item,
      ),
    );
  }, []);

  const completeSale = useCallback<PosContextValue["completeSale"]>(
    async (params) => {
      const db = dbRef.current;
      if (!db || !session) throw new Error("Sesi kasir tidak aktif.");

      // Cek sisa ruang penyimpanan sebelum transaksi baru (SRS 4.3, <100MB blokir!)
      const disk = await refreshDiskStatus();
      if (disk.level === "BLOCKED") {
        throw new Error(disk.message ?? "Penyimpanan tablet penuh (<100 MB).");
      }

      // Pastikan ada shift aktif (auto-buka Rp0 jika kasir melewati modal)
      let shiftId = activeShift?.id ?? null;
      if (!shiftId) {
        const autoShift = openShiftOffline(db, {
          session,
          modalAwal: 0,
          catatan: "Dibuka otomatis saat transaksi pertama",
        });
        shiftId = autoShift.id;
      }

      const isOffline = !(workerRef.current?.getSnapshot().isOnline ?? false);
      const { penjualan, durationMs } = savePenjualanOffline(db, {
        session,
        sesiKasirId: shiftId,
        cart,
        metodeBayar: params.metodeBayar,
        uangDiterima: params.uangDiterima,
        referensiPembayaran: params.referensiPembayaran,
        allowNegativeStock: params.allowNegativeStock,
        negativeStockReason: params.negativeStockReason,
        createdOffline: isOffline,
        clientTransactionId: params.clientTransactionId,
      });

      setLastCompletedSale(penjualan);
      setLastSaveDurationMs(durationMs);
      setCartRaw([]);
      setPrefilledCash(null);
      refreshLocalData();
      setRoute("POS-06");

      // Trigger background sync non-blocking bila online
      if (!isOffline) {
        void workerRef.current?.syncNow().then(() => {
          const fresh = getPenjualanDetail(db, penjualan.id);
          if (fresh) setLastCompletedSale(fresh);
        });
      }
      return penjualan;
    },
    [activeShift?.id, cart, refreshDiskStatus, refreshLocalData, session],
  );

  const voidSale = useCallback<PosContextValue["voidSale"]>(
    async (transaksiId, alasan) => {
      const db = dbRef.current;
      if (!db || !session) throw new Error("Sesi kasir tidak aktif.");
      const updated = voidPenjualanOffline(db, {
        transaksiId,
        alasan,
        userId: session.userId,
      });
      refreshLocalData();
      showToast(
        "success",
        `Transaksi ${updated.nomorTransaksi} dibatalkan (VOID). Stok dikembalikan.`,
      );
      void workerRef.current?.syncNow();
      return updated;
    },
    [refreshLocalData, session, showToast],
  );

  const createPembelian = useCallback<PosContextValue["createPembelian"]>(
    async (params) => {
      const db = dbRef.current;
      if (!db || !session) throw new Error("Sesi kasir tidak aktif.");

      const disk = await refreshDiskStatus();
      if (disk.level === "BLOCKED") {
        throw new Error(disk.message ?? "Penyimpanan tablet penuh (<100 MB).");
      }

      let shiftId = activeShift?.id ?? null;
      if (!shiftId && params.sumberBayar === "LACI_KASIR") {
        const autoShift = openShiftOffline(db, {
          session,
          modalAwal: 0,
          catatan: "Dibuka otomatis saat barang masuk dari laci kasir",
        });
        shiftId = autoShift.id;
      }

      const isOffline = !(workerRef.current?.getSnapshot().isOnline ?? false);
      const saved = savePembelianOffline(db, {
        session,
        sesiKasirId: shiftId,
        pemasokId: params.pemasokId,
        nomorNotaPemasok: params.nomorNotaPemasok,
        sumberBayar: params.sumberBayar,
        catatan: params.catatan,
        items: params.items,
        photo: params.photo,
        createdOffline: isOffline,
      });

      refreshLocalData();
      setSelectedPembelianId(saved.pembelian.id);
      setRoute("POS-07");

      if (saved.marginAlertCount > 0) {
        showToast(
          "warning",
          `Barang masuk ${saved.pembelian.nomorPembelian} tersimpan. ${saved.marginAlertCount} SKU margin tipis akan dilaporkan ke Pengurus.`,
        );
      } else {
        showToast("success", `Barang masuk ${saved.pembelian.nomorPembelian} berhasil disimpan.`);
      }

      if (!isOffline) {
        void workerRef.current?.syncNow();
      }
      return { pembelian: saved.pembelian, marginAlertCount: saved.marginAlertCount };
    },
    [activeShift?.id, refreshDiskStatus, refreshLocalData, session, showToast],
  );

  const attachPembelianPhoto = useCallback(
    (pembelianId: string, photo: AttachedPhotoInput) => {
      const db = dbRef.current;
      if (!db) return;
      enqueuePembelianPhoto(db, pembelianId, photo);
      refreshLocalData();
      showToast("info", "Foto nota dimasukkan ke antrean unggah.");
      void workerRef.current?.syncNow();
    },
    [refreshLocalData, showToast],
  );

  const recordOpname = useCallback(
    (barangId: string, stokFisik: number, alasan: string) => {
      const db = dbRef.current;
      if (!db || !session) throw new Error("Sesi kasir tidak aktif.");
      const res = saveOpnameOffline(db, { session, barangId, stokFisik, alasan });
      refreshLocalData();
      showToast(
        res.selisih === 0 ? "success" : "warning",
        res.selisih === 0
          ? `Opname ${res.kodeSku} sesuai (${res.stokFisik} ${res.satuan}).`
          : `Opname ${res.kodeSku} tersimpan (selisih ${res.selisih > 0 ? "+" : ""}${res.selisih} ${res.satuan}).`,
      );
      void workerRef.current?.syncNow();
      return res;
    },
    [refreshLocalData, session, showToast],
  );

  const triggerSync = useCallback<PosContextValue["triggerSync"]>(
    async (opts) => {
      const worker = workerRef.current;
      if (!worker) {
        return {
          skipped: true,
          reason: "NOT_READY",
          outboxProcessed: 0,
          outboxCreated: 0,
          outboxDuplicates: 0,
          outboxRejected: 0,
          photosUploaded: 0,
          photosFailed: 0,
          masterPulled: false,
          requiresRelogin: false,
          warnings: [],
        };
      }
      const rep = await worker.syncNow(opts);
      refreshLocalData();
      if (rep.skipped && rep.reason === "OFFLINE") {
        showToast(
          "warning",
          "Perangkat sedang offline. Antrean akan terkirim otomatis saat terhubung.",
        );
      } else if (rep.requiresRelogin) {
        showToast("warning", "Sesi kedaluwarsa. Login ulang untuk melanjutkan sinkronisasi.");
      } else if (rep.outboxRejected > 0 || rep.photosFailed > 0) {
        showToast(
          "danger",
          `Sinkron selesai dengan ${rep.outboxRejected} transaksi & ${rep.photosFailed} foto gagal.`,
        );
      } else if (rep.outboxProcessed > 0 || rep.photosUploaded > 0) {
        showToast(
          "success",
          `Sinkron berhasil: ${rep.outboxProcessed} transaksi, ${rep.photosUploaded} foto nota.`,
        );
      } else if (rep.masterPulled) {
        showToast("success", "Data master & saldo stok berhasil diperbarui.");
      }
      return rep;
    },
    [refreshLocalData, showToast],
  );

  const retryOutboxSeq = useCallback(
    async (seq: number) => {
      const db = dbRef.current;
      if (!db) return;
      retryOutboxItem(db, seq);
      refreshLocalData();
      await triggerSync();
    },
    [refreshLocalData, triggerSync],
  );

  const retryAllFailed = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return;
    const count = retryAllFailedOutbox(db);
    refreshLocalData();
    if (count > 0) {
      await triggerSync();
    }
  }, [refreshLocalData, triggerSync]);

  const retryPhotoId = useCallback(
    async (id: string) => {
      const db = dbRef.current;
      if (!db) return;
      retryPhotoItem(db, id);
      refreshLocalData();
      await triggerSync();
    },
    [refreshLocalData, triggerSync],
  );

  const cleanPhotoCache = useCallback(async () => {
    const db = dbRef.current;
    if (!db) return 0;
    const uris = listSyncedPhotoLocalUris(db);
    const removed = await cleanupSyncedPhotoCache(uris);
    await refreshDiskStatus();
    showToast(
      "info",
      removed > 0
        ? `${removed} cache foto nota tersinkron berhasil dibersihkan.`
        : "Tidak ada cache foto tersinkron yang perlu dibersihkan.",
    );
    return removed;
  }, [refreshDiskStatus, showToast]);

  const connectPrinter = useCallback(
    async (device: ThermalPrinterDevice) => {
      const active = await printerRef.current.connect(device);
      setConnectedPrinter(active);
      await storageRef.current?.setSavedPrinterJson(JSON.stringify(active));
      showToast("success", `Printer terhubung: ${active.name}`);
    },
    [showToast],
  );

  const disconnectPrinter = useCallback(async () => {
    await printerRef.current.disconnect();
    setConnectedPrinter(null);
    await storageRef.current?.setSavedPrinterJson(null);
    showToast("info", "Koneksi printer thermal diputuskan.");
  }, [showToast]);

  const getPenjualanById = useCallback((id: string) => {
    if (!dbRef.current) return null;
    return getPenjualanDetail(dbRef.current, id);
  }, []);

  const getPembelianById = useCallback((id: string) => {
    if (!dbRef.current) return null;
    return getPembelianDetail(dbRef.current, id);
  }, []);

  const findByCode = useCallback((code: string) => {
    if (!dbRef.current) return null;
    return findBarangByBarcodeOrSku(dbRef.current, code);
  }, []);

  const value: PosContextValue = {
    ready,
    route,
    navigate,
    session,
    apiBaseUrl,
    updateApiBaseUrl,
    savedKodePerangkat,
    cachedOfflineInfo,
    login,
    relogin,
    logout,
    updateProfile,
    refreshProfile,
    changePassword,
    reloginModalOpen,
    dismissReloginModal: () => setReloginModalOpen(false),
    sidebarCollapsed,
    toggleSidebarCollapsed,
    activeShift,
    shifts,
    openShiftModalOpen,
    setOpenShiftModalOpen,
    openShift,
    closeShift,
    kopdesProfile,
    barangList,
    promoList,
    pemasokList,
    penjualanList,
    pembelianList,
    opnameList,
    outboxList,
    photoQueueList,
    getPenjualanById,
    getPembelianById,
    findByCode,
    refreshLocalData,
    cartRaw,
    cart,
    addToCart,
    setCartQty,
    removeFromCart,
    clearCart,
    applyPriceOverride,
    clearPriceOverride,
    prefilledCash,
    setPrefilledCash,
    lastCompletedSale,
    lastSaveDurationMs,
    completeSale,
    voidSale,
    createPembelian,
    attachPembelianPhoto,
    selectedPembelianId,
    setSelectedPembelianId,
    recordOpname,
    syncStatus,
    diskStatus,
    triggerSync,
    retryOutboxSeq,
    retryAllFailed,
    retryPhotoId,
    cleanPhotoCache,
    refreshDiskStatus,
    printer: printerRef.current,
    connectedPrinter,
    connectPrinter,
    disconnectPrinter,
    toast,
    showToast,
  };

  return <PosContext.Provider value={value}>{children}</PosContext.Provider>;
}

export function usePos(): PosContextValue {
  const ctx = useContext(PosContext);
  if (!ctx) throw new Error("usePos harus digunakan di dalam PosStoreProvider");
  return ctx;
}
