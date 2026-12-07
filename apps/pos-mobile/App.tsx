import "./src/polyfills";
import "./global.css";
import { IBMPlexMono_400Regular } from "@expo-google-fonts/ibm-plex-mono/400Regular";
import { IBMPlexMono_500Medium } from "@expo-google-fonts/ibm-plex-mono/500Medium";
import { IBMPlexMono_600SemiBold } from "@expo-google-fonts/ibm-plex-mono/600SemiBold";
import { Newsreader_400Regular } from "@expo-google-fonts/newsreader/400Regular";
import { Newsreader_500Medium } from "@expo-google-fonts/newsreader/500Medium";
import { Newsreader_600SemiBold } from "@expo-google-fonts/newsreader/600SemiBold";
import { Newsreader_700Bold } from "@expo-google-fonts/newsreader/700Bold";
import { PlusJakartaSans_400Regular } from "@expo-google-fonts/plus-jakarta-sans/400Regular";
import { PlusJakartaSans_500Medium } from "@expo-google-fonts/plus-jakarta-sans/500Medium";
import { PlusJakartaSans_600SemiBold } from "@expo-google-fonts/plus-jakarta-sans/600SemiBold";
import { PlusJakartaSans_700Bold } from "@expo-google-fonts/plus-jakarta-sans/700Bold";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { ActivityIndicator, Platform, Text, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ToastBanner } from "./src/components/Common";
import { PosSidebarLayout } from "./src/components/IconRail";
import { KopdesLogoMark } from "./src/components/KopdesLogo";
import { OpenShiftModal } from "./src/components/OpenShiftModal";
import { ReloginModal } from "./src/components/ReloginModal";
import { BarcodeScannerScreen } from "./src/screens/BarcodeScannerScreen";
import { CashierScreen } from "./src/screens/CashierScreen";
import { CheckoutScreen } from "./src/screens/CheckoutScreen";
import { GuideScreen } from "./src/screens/GuideScreen";
import { LoginScreen } from "./src/screens/LoginScreen";
import { PaymentSuccessScreen } from "./src/screens/PaymentSuccessScreen";
import { PrinterSettingsScreen } from "./src/screens/PrinterSettingsScreen";
import { ProfileScreen } from "./src/screens/ProfileScreen";
import { ReceivingCreateScreen } from "./src/screens/ReceivingCreateScreen";
import { ReceivingListScreen } from "./src/screens/ReceivingListScreen";
import { SalesHistoryScreen } from "./src/screens/SalesHistoryScreen";
import { ShiftRecapScreen } from "./src/screens/ShiftRecapScreen";
import { StockOpnameScreen } from "./src/screens/StockOpnameScreen";
import { SyncQueueScreen } from "./src/screens/SyncQueueScreen";
import { PosStoreProvider, usePos } from "./src/state/PosContext";
import { POS_COLORS } from "./src/theme";

function PosShell({ fontsReady }: { fontsReady: boolean }) {
  const {
    ready,
    route,
    session,
    openShiftModalOpen,
    setOpenShiftModalOpen,
    openShift,
    reloginModalOpen,
    dismissReloginModal,
    relogin,
    syncStatus,
    toast,
  } = usePos();

  if (!ready || !fontsReady) {
    return (
      <View
        style={{ backgroundColor: POS_COLORS.bg }}
        className="flex-1 items-center justify-center gap-3"
      >
        <KopdesLogoMark size={56} />
        <Text
          style={{ color: POS_COLORS.ink }}
          className={
            fontsReady ? "text-xl font-display-semibold text-ink" : "text-lg font-semibold"
          }
        >
          Kopdes Merah Putih POS
        </Text>
        <ActivityIndicator size="small" color={POS_COLORS.brand} />
        <Text style={{ color: POS_COLORS.inkSecondary }} className="text-xs">
          Memuat basis data offline lokal...
        </Text>
      </View>
    );
  }

  if (!session || route === "POS-01") {
    return (
      <View className="flex-1 bg-surface-bg">
        <LoginScreen />
        <ToastBanner toast={toast} />
      </View>
    );
  }

  const renderScreen = () => {
    switch (route) {
      case "POS-02":
        return <CashierScreen />;
      case "POS-03":
        return <BarcodeScannerScreen />;
      case "POS-04":
        return <CheckoutScreen mode="TUNAI" />;
      case "POS-05":
        return <CheckoutScreen mode="QRIS_STATIS" />;
      case "POS-06":
        return <PaymentSuccessScreen />;
      case "POS-07":
        return <ReceivingListScreen />;
      case "POS-08":
        return <ReceivingCreateScreen />;
      case "POS-09":
        return <StockOpnameScreen />;
      case "POS-10":
        return <SalesHistoryScreen />;
      case "POS-11":
        return <SyncQueueScreen />;
      case "POS-12":
        return <ShiftRecapScreen />;
      case "POS-13":
        return <PrinterSettingsScreen />;
      case "POS-14":
        return <ProfileScreen />;
      case "POS-15":
        return <GuideScreen />;
      default:
        return <CashierScreen />;
    }
  };

  const pendingTotal =
    syncStatus.pendingOutboxCount +
    syncStatus.pendingPhotoCount +
    syncStatus.failedOutboxCount +
    syncStatus.failedPhotoCount;

  return (
    <View className="flex-1 bg-surface-bg">
      <PosSidebarLayout>{renderScreen()}</PosSidebarLayout>

      <OpenShiftModal
        visible={openShiftModalOpen}
        kasirNama={session.nama}
        kodePerangkat={session.kodePerangkat}
        onOpenShift={openShift}
        onDismiss={() => setOpenShiftModalOpen(false)}
      />

      <ReloginModal
        visible={reloginModalOpen}
        username={session.username}
        pendingCount={pendingTotal}
        onSubmit={relogin}
        onDismiss={dismissReloginModal}
      />

      <ToastBanner toast={toast} />
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Newsreader_400Regular,
    Newsreader_500Medium,
    Newsreader_600SemiBold,
    Newsreader_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    IBMPlexMono_400Regular,
    IBMPlexMono_500Medium,
    IBMPlexMono_600SemiBold,
  });

  useEffect(() => {
    if (Platform.OS === "android" || Platform.OS === "ios") {
      void import("expo-screen-orientation")
        .then((ScreenOrientation) =>
          ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE),
        )
        .catch(() => {});
    }
  }, []);

  return (
    <SafeAreaProvider>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: POS_COLORS.bg }}
        edges={["top", "left", "right"]}
      >
        <StatusBar style="dark" backgroundColor={POS_COLORS.bg} />
        <PosStoreProvider>
          <PosShell fontsReady={fontsLoaded || Boolean(fontError)} />
        </PosStoreProvider>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
