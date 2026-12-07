import { Text, View } from "react-native";
import Svg, { Circle, Path, Rect } from "react-native-svg";
import { POS_COLORS } from "../theme";

export function KopdesLogoMark({ size = 38 }: { size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.28),
        backgroundColor: POS_COLORS.brand,
      }}
      className="items-center justify-center"
    >
      <Svg width={size * 0.68} height={size * 0.68} viewBox="0 0 32 32" fill="none">
        {/* Matahari lembut editorial di belakang atap */}
        <Circle cx={23} cy={8} r={3} fill={POS_COLORS.blush} fillOpacity={0.75} />
        {/* Atap rumah koperasi */}
        <Path
          d="M4.5 16L16 6.8L27.5 16"
          stroke={POS_COLORS.card}
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Dinding gerai */}
        <Path
          d="M8.5 14.5V25.5H23.5V14.5"
          stroke={POS_COLORS.card}
          strokeWidth={2.2}
          strokeLinejoin="round"
        />
        {/* Jendela koperasi 2x2 */}
        <Rect x={12.2} y={17.8} width={3} height={3} rx={0.6} fill={POS_COLORS.card} />
        <Rect x={16.8} y={17.8} width={3} height={3} rx={0.6} fill={POS_COLORS.card} />
      </Svg>
    </View>
  );
}

export function KopdesWordmark({ compact = false }: { compact?: boolean }) {
  return (
    <View className="flex-row items-center gap-3">
      <KopdesLogoMark size={compact ? 34 : 42} />
      <View>
        <Text
          className={
            compact
              ? "text-base font-display-semibold text-ink leading-5"
              : "text-xl font-display-semibold text-ink leading-6"
          }
        >
          Kopdes <Text className="text-brand">Merah Putih</Text>
        </Text>
        {!compact && (
          <Text className="text-[10px] font-mono-medium uppercase tracking-widest text-ink-muted mt-0.5">
            Kasir Tablet • Offline-First
          </Text>
        )}
      </View>
    </View>
  );
}
