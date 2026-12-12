import { useEffect, type ReactNode } from "react";
import { Image, Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import { SymbolView } from "expo-symbols";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { fonts, useTheme } from "./theme";

/** Strong ease-out: the built-in curves are too weak to read as intentional. */
export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

/** A Pressable that scales down slightly while held: fast in, unhurried out. */
export function PressScale({
  children,
  style,
  scale = 0.97,
  ...props
}: PressableProps & { children: ReactNode; style?: StyleProp<ViewStyle>; scale?: number }) {
  const pressed = useSharedValue(0);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: 1 - pressed.value * (1 - scale) }] }));
  return (
    <Pressable
      {...props}
      onPressIn={(e) => {
        pressed.value = withTiming(1, { duration: 100, easing: EASE_OUT });
        props.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        pressed.value = withTiming(0, { duration: 180, easing: EASE_OUT });
        props.onPressOut?.(e);
      }}
    >
      <Animated.View style={[style, anim]}>{children}</Animated.View>
    </Pressable>
  );
}

/** A placeholder bar with a slow shimmer, for content that's loading. */
export function Skeleton({ width, height = 14, style }: { width: number | `${number}%`; height?: number; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const t = useSharedValue(0.5);
  useEffect(() => {
    if (!reduced) t.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, [reduced]);
  const anim = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 1], [0.35, 0.8]) }));
  return <Animated.View style={[{ width, height, borderRadius: height / 2, backgroundColor: colors.line }, anim, style]} />;
}

/**
 * Rings around a waveform that slowly breathe outwards, like sound spreading through a hall. The only repeating
 * motion in Saff, kept for active listening. With Reduce Motion on, the rings stay still.
 */
export function BreathingRings({ size, active = true, level = 0 }: { size: number; active?: boolean; level?: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {reduced
        ? [0.62, 0.81, 1].map((k) => (
            <View
              key={k}
              style={{
                position: "absolute",
                width: size * k,
                height: size * k,
                borderRadius: (size * k) / 2,
                borderWidth: 1,
                borderColor: colors.accent,
                opacity: 1.15 - k,
              }}
            />
          ))
        : [0, 1, 2].map((i) => <Ring key={i} size={size} delay={i * 1000} active={active} />)}
      <View
        style={{
          position: "absolute",
          width: size * 0.42,
          height: size * 0.42,
          borderRadius: size * 0.21,
          borderWidth: 1.5,
          borderColor: colors.accent,
        }}
      />
      <LevelCore size={size * 0.42} level={reduced ? 0 : level} />
    </View>
  );
}

function Ring({ size, delay, active }: { size: number; delay: number; active: boolean }) {
  const { colors } = useTheme();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!active) {
      t.value = withTiming(0, { duration: 400 });
      return;
    }
    const id = setTimeout(() => {
      t.value = withRepeat(withTiming(1, { duration: 3000, easing: Easing.out(Easing.quad) }), -1, false);
    }, delay);
    return () => clearTimeout(id);
  }, [active]);
  const anim = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 0.15, 1], [0, 0.5, 0]),
    transform: [{ scale: interpolate(t.value, [0, 1], [0.42, 1]) }],
  }));
  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 1, borderColor: colors.accent }, anim]}
    />
  );
}

/** The waveform in the middle, swelling gently with the live input level (0..1). */
function LevelCore({ size, level }: { size: number; level: number }) {
  const { colors } = useTheme();
  const s = useSharedValue(1);
  useEffect(() => {
    s.value = withTiming(1 + level * 0.18, { duration: 120 });
  }, [level]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={[{ width: size, height: size, alignItems: "center", justifyContent: "center" }, anim]}>
      <SymbolView name="waveform" tintColor={colors.accent} size={size * 0.42} />
    </Animated.View>
  );
}

/** The divider above an ayah: two hairlines and a small eight-pointed star. */
export function Ornament({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const square = { position: "absolute", width: 11, height: 11, borderWidth: 1.3, borderColor: colors.accent } as const;
  return (
    <View style={[{ flexDirection: "row", alignItems: "center", gap: 14, alignSelf: "center" }, style]} accessible={false}>
      <View style={{ width: 72, height: 1, backgroundColor: colors.line }} />
      <View style={{ width: 16, height: 16, alignItems: "center", justifyContent: "center" }}>
        <View style={square} />
        <View style={[square, { transform: [{ rotate: "45deg" }] }]} />
        <View style={{ width: 3, height: 3, borderRadius: 2, backgroundColor: colors.accent }} />
      </View>
      <View style={{ width: 72, height: 1, backgroundColor: colors.line }} />
    </View>
  );
}

/** Saff's fixed mark (the gold arch on green, the same in every appearance) beside the wordmark. */
export function Wordmark({ size = 36 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }} accessible accessibilityRole="header" accessibilityLabel="Saff">
      <Image source={require("../assets/mark-tile.png")} style={{ width: size, height: size, borderRadius: size * 0.24 }} />
      <Text style={{ color: colors.text, fontFamily: fonts.display, fontSize: size * 1.05 }}>Saff</Text>
    </View>
  );
}

/** dBFS metering (about -60..0) to a 0..1 level. */
export function meterToLevel(db: number | undefined) {
  if (db == null || !isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db + 50) / 45));
}
