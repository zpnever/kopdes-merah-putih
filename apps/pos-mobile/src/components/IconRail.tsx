import {
  BookOpen,
  Boxes,
  Calculator,
  ChevronLeft,
  ChevronUp,
  History,
  LogOut,
  PackagePlus,
  RefreshCw,
  ShoppingCart,
  UserRound,
} from "lucide-react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, Easing, Modal, Pressable, ScrollView, Text, View } from "react-native";
import { POS_CONFIG } from "../config";
import { usePos } from "../state/PosContext";
import { POPOVER_SHADOW, POS_COLORS, POS_FONTS, SOFT_CARD_SHADOW, getInitials } from "../theme";
import type { PosRoute } from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { KopdesLogoMark } from "./KopdesLogo";

interface NavItem {
  id: PosRoute;
  label: string;
  shortLabel: string;
  activeOn: readonly PosRoute[];
  badge?: number;
  badgeDanger?: boolean;
  icon: (color: string) => ReactNode;
}

const EXPANDED_W = POS_CONFIG.sidebarWidthDp; // 200
const COLLAPSED_W = POS_CONFIG.railWidthDp; // 72
const HEADER_H = 70;
const TOGGLE_SIZE = 28;

/**
 * Wrapper layout sidebar + konten *Fieldnote Nusantara*:
 * - Menggunakan plain `style` object pada semua `Pressable` & child `View`
 *   (menghindari bug `style={({ pressed }) => ...}` pada NativeWind v4 / `react-native-css-interop`).
 * - Animasi transisi smooth (`220ms`, cubic out) untuk lebar sidebar (`200 dp ↔ 72 dp`),
 *   rotasi ikon chevron (`0° ↔ 180°`), dan posisi tombol minimize tepat di garis vertikal samping logo.
 */
export function PosSidebarLayout({ children }: { children: ReactNode }) {
  const {
    route,
    navigate,
    session,
    kopdesProfile,
    syncStatus,
    logout,
    activeShift,
    sidebarCollapsed,
    toggleSidebarCollapsed,
  } = usePos();

  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);

  const widthAnim = useRef(new Animated.Value(sidebarCollapsed ? COLLAPSED_W : EXPANDED_W)).current;
  const progressAnim = useRef(new Animated.Value(sidebarCollapsed ? 0 : 1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(widthAnim, {
        toValue: sidebarCollapsed ? COLLAPSED_W : EXPANDED_W,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(progressAnim, {
        toValue: sidebarCollapsed ? 0 : 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]).start();
  }, [sidebarCollapsed, widthAnim, progressAnim]);

  const expandedOpacity = progressAnim.interpolate({
    inputRange: [0.3, 1],
    outputRange: [0, 1],
    extrapolate: "clamp",
  });

  const chevronRotate = progressAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ["180deg", "0deg"],
  });

  const toggleLeft = Animated.subtract(widthAnim, TOGGLE_SIZE / 2);

  const pendingCount = syncStatus.pendingOutboxCount + syncStatus.pendingPhotoCount;
  const failedCount = syncStatus.failedOutboxCount + syncStatus.failedPhotoCount;
  const syncBadge = failedCount > 0 ? failedCount : pendingCount;

  const userName = session?.nama ?? "Kasir";
  const username = session?.username ?? "kasir";
  const firstName = userName.trim().split(/\s+/)[0] ?? userName;
  const initials = getInitials(userName);
  const kodePerangkat = session?.kodePerangkat ?? "TAB01";
  const kopdesNama = kopdesProfile?.nama ?? session?.kopdesNama ?? "Kopdes Merah Putih";
  const mustChangePw = Boolean(session?.wajibGantiSandi);

  const mainItems: NavItem[] = [
    {
      id: "POS-02",
      label: "Penjualan",
      shortLabel: "Kasir",
      activeOn: ["POS-02", "POS-03", "POS-04", "POS-05", "POS-06"],
      icon: (color) => <ShoppingCart size={18} color={color} />,
    },
    {
      id: "POS-07",
      label: "Barang Masuk",
      shortLabel: "Masuk",
      activeOn: ["POS-07", "POS-08"],
      icon: (color) => <PackagePlus size={18} color={color} />,
    },
    {
      id: "POS-09",
      label: "Stok & Opname",
      shortLabel: "Stok",
      activeOn: ["POS-09"],
      icon: (color) => <Boxes size={18} color={color} />,
    },
    {
      id: "POS-10",
      label: "Riwayat",
      shortLabel: "Riwayat",
      activeOn: ["POS-10"],
      icon: (color) => <History size={18} color={color} />,
    },
    {
      id: "POS-11",
      label: "Sinkronisasi",
      shortLabel: "Sinkron",
      activeOn: ["POS-11"],
      badge: syncBadge > 0 ? syncBadge : undefined,
      badgeDanger: failedCount > 0,
      icon: (color) => <RefreshCw size={18} color={color} />,
    },
    {
      id: "POS-12",
      label: "Rekap Shift",
      shortLabel: "Rekap",
      activeOn: ["POS-12"],
      icon: (color) => <Calculator size={18} color={color} />,
    },
  ];

  const handleLogoutPress = () => {
    setMenuOpen(false);
    setLogoutConfirmOpen(true);
  };

  const handleOpenProfile = () => {
    setMenuOpen(false);
    navigate("POS-14");
  };

  const handleOpenGuide = () => {
    setMenuOpen(false);
    navigate("POS-15");
  };

  const accountRouteActive = route === "POS-14" || route === "POS-15";

  return (
    <View
      style={{
        flex: 1,
        flexDirection: "row",
        position: "relative",
        backgroundColor: POS_COLORS.bg,
      }}
    >
      {/* Sidebar kiri dengan transisi lebar halus */}
      <Animated.View
        style={{
          width: widthAnim,
          backgroundColor: POS_COLORS.sidebar,
          borderRightWidth: 1,
          borderRightColor: POS_COLORS.border,
          flexDirection: "column",
          justifyContent: "space-between",
          overflow: "hidden",
        }}
      >
        {/* Header Brand — tinggi tetap 70 dp sejajar garis bawah TopBar */}
        <View
          style={{
            height: HEADER_H,
            borderBottomWidth: 1,
            borderBottomColor: POS_COLORS.border,
            justifyContent: "center",
            paddingHorizontal: sidebarCollapsed ? 0 : 14,
            alignItems: sidebarCollapsed ? "center" : "flex-start",
          }}
        >
          <Pressable
            key={sidebarCollapsed ? "brand-mini" : "brand-full"}
            onPress={() => navigate("POS-02")}
            className="active:opacity-80"
          >
            <View
              style={{
                width: sidebarCollapsed ? COLLAPSED_W : EXPANDED_W - 34,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: sidebarCollapsed ? "center" : "flex-start",
              }}
            >
              <KopdesLogoMark size={36} />
              {!sidebarCollapsed && (
                <Animated.View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    marginLeft: 10,
                    opacity: expandedOpacity,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: POS_FONTS.displaySemiBold,
                      fontSize: 16,
                      lineHeight: 20,
                      color: POS_COLORS.ink,
                    }}
                  >
                    Kopdes <Text style={{ color: POS_COLORS.brand }}>POS</Text>
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: POS_FONTS.monoMedium,
                      fontSize: 9,
                      letterSpacing: 1.1,
                      color: POS_COLORS.inkMuted,
                      textTransform: "uppercase",
                      marginTop: 1,
                    }}
                  >
                    {kodePerangkat}
                  </Text>
                </Animated.View>
              )}
            </View>
          </Pressable>
        </View>

        {/* Daftar Menu Utama — Scrollable agar tidak pernah terpotong */}
        <ScrollView
          style={{ flex: 1 }}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{
            paddingVertical: 10,
            paddingHorizontal: sidebarCollapsed ? 6 : 10,
            gap: 4,
          }}
        >
          {!sidebarCollapsed && (
            <Animated.Text
              numberOfLines={1}
              style={{
                opacity: expandedOpacity,
                width: EXPANDED_W - 20,
                paddingHorizontal: 10,
                paddingBottom: 4,
                fontFamily: POS_FONTS.monoMedium,
                fontSize: 10,
                letterSpacing: 1.1,
                textTransform: "uppercase",
                color: POS_COLORS.inkMuted,
              }}
            >
              Operasional
            </Animated.Text>
          )}

          {mainItems.map((item) => {
            const isActive = item.activeOn.includes(route);
            const iconColor = isActive ? POS_COLORS.brand : POS_COLORS.inkSecondary;

            if (sidebarCollapsed) {
              return (
                <Pressable
                  key={`${item.id}-mini`}
                  onPress={() => navigate(item.id)}
                  className="active:opacity-75"
                >
                  <View
                    style={{
                      position: "relative",
                      width: "100%",
                      minHeight: 52,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: isActive ? POS_COLORS.border : "transparent",
                      backgroundColor: isActive ? POS_COLORS.card : "transparent",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      paddingVertical: 6,
                      paddingHorizontal: 2,
                    }}
                  >
                    {isActive && (
                      <View
                        style={{
                          position: "absolute",
                          left: 0,
                          top: 10,
                          bottom: 10,
                          width: 3,
                          borderTopRightRadius: 3,
                          borderBottomRightRadius: 3,
                          backgroundColor: POS_COLORS.brand,
                        }}
                      />
                    )}
                    {item.icon(iconColor)}
                    <Text
                      numberOfLines={1}
                      textBreakStrategy="simple"
                      style={{
                        fontFamily: isActive ? POS_FONTS.sansSemiBold : POS_FONTS.sansMedium,
                        fontSize: 10,
                        lineHeight: 13,
                        includeFontPadding: false,
                        color: isActive ? POS_COLORS.ink : POS_COLORS.inkSecondary,
                        marginTop: 4,
                        textAlign: "center",
                        width: "100%",
                      }}
                    >
                      {item.shortLabel}
                    </Text>
                    {item.badge !== undefined && (
                      <View
                        style={{
                          position: "absolute",
                          top: 4,
                          right: 4,
                          minWidth: 16,
                          height: 16,
                          paddingHorizontal: 4,
                          borderRadius: 8,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: item.badgeDanger ? POS_COLORS.brand : POS_COLORS.warning,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: POS_FONTS.monoSemiBold,
                            fontSize: 9,
                            lineHeight: 11,
                            color: POS_COLORS.inkCream,
                            includeFontPadding: false,
                          }}
                        >
                          {item.badge > 99 ? "99+" : item.badge}
                        </Text>
                      </View>
                    )}
                  </View>
                </Pressable>
              );
            }

            return (
              <Pressable
                key={`${item.id}-full`}
                onPress={() => navigate(item.id)}
                className="active:opacity-75"
              >
                <View
                  style={{
                    position: "relative",
                    width: EXPANDED_W - 20,
                    minHeight: 44,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: isActive ? POS_COLORS.border : "transparent",
                    backgroundColor: isActive ? POS_COLORS.card : "transparent",
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                  }}
                >
                  {isActive && (
                    <View
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 9,
                        bottom: 9,
                        width: 3,
                        borderTopRightRadius: 3,
                        borderBottomRightRadius: 3,
                        backgroundColor: POS_COLORS.brand,
                      }}
                    />
                  )}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      flex: 1,
                      minWidth: 0,
                      paddingRight: 6,
                    }}
                  >
                    {item.icon(iconColor)}
                    <Animated.Text
                      numberOfLines={1}
                      style={{
                        flex: 1,
                        marginLeft: 10,
                        opacity: expandedOpacity,
                        fontFamily: isActive ? POS_FONTS.sansSemiBold : POS_FONTS.sansMedium,
                        fontSize: 13,
                        lineHeight: 18,
                        includeFontPadding: false,
                        color: isActive ? POS_COLORS.ink : POS_COLORS.inkSecondary,
                      }}
                    >
                      {item.label}
                    </Animated.Text>
                  </View>
                  {item.badge !== undefined && (
                    <View
                      style={{
                        flexShrink: 0,
                        minWidth: 20,
                        height: 20,
                        paddingHorizontal: 6,
                        borderRadius: 10,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: item.badgeDanger ? POS_COLORS.brand : POS_COLORS.warning,
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: POS_FONTS.monoSemiBold,
                          fontSize: 10,
                          lineHeight: 12,
                          color: POS_COLORS.inkCream,
                          includeFontPadding: false,
                        }}
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </Text>
                    </View>
                  )}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Pojok Kiri Bawah: Avatar & Nama Akun (plain View style anti-drop NativeWind) */}
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: POS_COLORS.border,
            padding: sidebarCollapsed ? 6 : 10,
            backgroundColor: POS_COLORS.sidebar,
          }}
        >
          {sidebarCollapsed ? (
            <Pressable
              key="avatar-mini"
              onPress={() => setMenuOpen(true)}
              accessibilityLabel="Buka menu akun kasir"
              className="active:opacity-80"
            >
              <View
                style={{
                  width: "100%",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  paddingVertical: 7,
                  paddingHorizontal: 2,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor:
                    menuOpen || accountRouteActive ? POS_COLORS.borderStrong : POS_COLORS.border,
                  backgroundColor: POS_COLORS.card,
                }}
              >
                <View style={{ position: "relative" }}>
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      backgroundColor: POS_COLORS.ink,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: POS_FONTS.sansSemiBold,
                        fontSize: 12,
                        color: POS_COLORS.inkCream,
                        includeFontPadding: false,
                      }}
                    >
                      {initials}
                    </Text>
                  </View>
                  {mustChangePw && (
                    <View
                      style={{
                        position: "absolute",
                        top: -1,
                        right: -1,
                        width: 9,
                        height: 9,
                        borderRadius: 5,
                        backgroundColor: POS_COLORS.brand,
                        borderWidth: 1.5,
                        borderColor: POS_COLORS.card,
                      }}
                    />
                  )}
                </View>
                <Text
                  numberOfLines={1}
                  textBreakStrategy="simple"
                  style={{
                    fontFamily: POS_FONTS.sansMedium,
                    fontSize: 10,
                    lineHeight: 13,
                    includeFontPadding: false,
                    color: POS_COLORS.ink,
                    marginTop: 4,
                    textAlign: "center",
                    width: "100%",
                  }}
                >
                  {firstName}
                </Text>
              </View>
            </Pressable>
          ) : (
            <Pressable
              key="avatar-full"
              onPress={() => setMenuOpen(true)}
              accessibilityLabel="Buka menu akun kasir"
              className="active:opacity-80"
            >
              <View
                style={{
                  width: EXPANDED_W - 20,
                  minHeight: 52,
                  flexDirection: "row",
                  alignItems: "center",
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor:
                    menuOpen || accountRouteActive ? POS_COLORS.borderStrong : POS_COLORS.border,
                  backgroundColor: POS_COLORS.card,
                }}
              >
                <View style={{ position: "relative", flexShrink: 0 }}>
                  <View
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: 17,
                      backgroundColor: POS_COLORS.ink,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontFamily: POS_FONTS.sansSemiBold,
                        fontSize: 12,
                        color: POS_COLORS.inkCream,
                        includeFontPadding: false,
                      }}
                    >
                      {initials}
                    </Text>
                  </View>
                  {mustChangePw && (
                    <View
                      style={{
                        position: "absolute",
                        top: -1,
                        right: -1,
                        width: 9,
                        height: 9,
                        borderRadius: 5,
                        backgroundColor: POS_COLORS.brand,
                        borderWidth: 1.5,
                        borderColor: POS_COLORS.card,
                      }}
                    />
                  )}
                </View>

                <Animated.View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    marginLeft: 10,
                    marginRight: 4,
                    opacity: expandedOpacity,
                  }}
                >
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: POS_FONTS.sansSemiBold,
                      fontSize: 12,
                      lineHeight: 16,
                      includeFontPadding: false,
                      color: POS_COLORS.ink,
                    }}
                  >
                    {userName}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      fontFamily: POS_FONTS.mono,
                      fontSize: 10,
                      lineHeight: 14,
                      includeFontPadding: false,
                      color: POS_COLORS.inkMuted,
                      marginTop: 2,
                    }}
                  >
                    @{username}
                  </Text>
                </Animated.View>

                <ChevronUp
                  size={15}
                  color={POS_COLORS.inkMuted}
                  style={{
                    flexShrink: 0,
                    transform: [{ rotate: menuOpen ? "180deg" : "0deg" }],
                  }}
                />
              </View>
            </Pressable>
          )}
        </View>
      </Animated.View>

      {/* Area Konten Utama */}
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>

      {/* Tombol Minimize/Expand bulat melayang tepat di garis vertikal samping logo */}
      <Animated.View
        pointerEvents="box-none"
        style={{
          position: "absolute",
          left: toggleLeft,
          top: (HEADER_H - TOGGLE_SIZE) / 2,
          width: TOGGLE_SIZE,
          height: TOGGLE_SIZE,
          zIndex: 50,
          elevation: 6,
        }}
      >
        <Pressable
          onPress={toggleSidebarCollapsed}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityLabel={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
          className="active:opacity-80"
        >
          <View
            style={{
              width: TOGGLE_SIZE,
              height: TOGGLE_SIZE,
              borderRadius: TOGGLE_SIZE / 2,
              backgroundColor: POS_COLORS.card,
              borderWidth: 1,
              borderColor: POS_COLORS.borderStrong,
              alignItems: "center",
              justifyContent: "center",
              ...SOFT_CARD_SHADOW,
              shadowOpacity: 0.12,
              elevation: 4,
            }}
          >
            <Animated.View style={{ transform: [{ rotate: chevronRotate }] }}>
              <ChevronLeft size={14} color={POS_COLORS.ink} strokeWidth={2.3} />
            </Animated.View>
          </View>
        </Pressable>
      </Animated.View>

      {/* Popover Menu Akun (Profil, Panduan, Keluar) */}
      <Modal
        visible={menuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuOpen(false)}
      >
        <Pressable
          onPress={() => setMenuOpen(false)}
          style={{ flex: 1, backgroundColor: "rgba(26, 41, 53, 0.14)" }}
        >
          <View
            style={{
              position: "absolute",
              left: 12,
              bottom: 76,
              width: 252,
              ...POPOVER_SHADOW,
            }}
            className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
          >
            {/* Header akun */}
            <View className="px-4 py-3.5 bg-surface-elevated/70 border-b border-surface-hairline">
              <View className="flex-row items-center gap-3">
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 19,
                    backgroundColor: POS_COLORS.ink,
                  }}
                  className="items-center justify-center"
                >
                  <Text className="text-xs font-sans-semibold text-ink-cream">{initials}</Text>
                </View>
                <View className="flex-1 min-w-0">
                  <Text numberOfLines={1} className="text-sm font-sans-semibold text-ink">
                    {userName}
                  </Text>
                  <Text numberOfLines={1} className="text-[11px] font-mono text-ink-muted">
                    @{username}
                  </Text>
                </View>
              </View>
              <View className="flex-row items-center justify-between gap-2 mt-2.5">
                <View className="px-2 py-0.5 rounded-full bg-surface-card border border-surface-border">
                  <Text className="text-[10px] font-mono-medium uppercase tracking-wider text-ink-secondary">
                    Kasir
                  </Text>
                </View>
                <Text
                  numberOfLines={1}
                  className="text-[10px] font-sans text-ink-muted flex-1 text-right"
                >
                  {kopdesNama}
                </Text>
              </View>
            </View>

            {/* Menu aksi */}
            <View className="p-1.5 gap-0.5">
              <Pressable
                onPress={handleOpenProfile}
                style={{ minHeight: 44 }}
                className={`flex-row items-center justify-between px-3 py-2.5 rounded-xl ${
                  route === "POS-14" ? "bg-surface-elevated" : "active:bg-surface-elevated"
                }`}
              >
                <View className="flex-row items-center gap-2.5">
                  <UserRound size={16} color={POS_COLORS.ink} />
                  <View>
                    <Text className="text-sm font-sans-medium text-ink">Profil</Text>
                    <Text className="text-[10px] font-sans text-ink-muted">
                      Edit profil & ganti kata sandi
                    </Text>
                  </View>
                </View>
                {mustChangePw && (
                  <View className="px-1.5 py-0.5 rounded-full bg-brand-soft border border-brand-border">
                    <Text className="text-[9px] font-mono-semibold text-brand">SANDI</Text>
                  </View>
                )}
              </Pressable>

              <Pressable
                onPress={handleOpenGuide}
                style={{ minHeight: 44 }}
                className={`flex-row items-center gap-2.5 px-3 py-2.5 rounded-xl ${
                  route === "POS-15" ? "bg-surface-elevated" : "active:bg-surface-elevated"
                }`}
              >
                <BookOpen size={16} color={POS_COLORS.ink} />
                <View>
                  <Text className="text-sm font-sans-medium text-ink">Panduan</Text>
                  <Text className="text-[10px] font-sans text-ink-muted">
                    Panduan singkat operasional POS
                  </Text>
                </View>
              </Pressable>
            </View>

            <View className="h-[1px] bg-surface-hairline mx-2" />

            <View className="p-1.5">
              <Pressable
                onPress={handleLogoutPress}
                style={{ minHeight: 44 }}
                className="flex-row items-center gap-2.5 px-3 py-2.5 rounded-xl active:bg-status-danger-bg"
              >
                <LogOut size={16} color={POS_COLORS.danger} />
                <Text className="text-sm font-sans-semibold text-status-danger">Keluar</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Modal>

      {/* Dialog Konfirmasi Keluar Sesi */}
      <ConfirmDialog
        visible={logoutConfirmOpen}
        tone="danger"
        eyebrow="Akhiri Sesi"
        title="Keluar dari sesi kasir?"
        icon={<LogOut size={18} color={POS_COLORS.brand} />}
        description={
          activeShift
            ? "Shift kasir saat ini masih terbuka. Anda tetap dapat keluar dan melanjutkan shift tersebut saat masuk kembali."
            : "Akhiri sesi kasir aktif pada tablet ini? Anda perlu masuk kembali untuk melayani transaksi."
        }
        notice={
          pendingCount > 0
            ? {
                tone: "warning",
                text: `Masih ada ${pendingCount} data menunggu sinkronisasi. Data lokal TETAP AMAN tersimpan di tablet ini.`,
              }
            : undefined
        }
        cancelLabel="Batal"
        confirmLabel="Ya, Keluar"
        confirmTone="brand"
        onCancel={() => setLogoutConfirmOpen(false)}
        onConfirm={() => {
          setLogoutConfirmOpen(false);
          void logout();
        }}
      />
    </View>
  );
}
