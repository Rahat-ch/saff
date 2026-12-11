import { useEffect, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { colors } from "./theme";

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
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 1100, easing: Easing.inOut(Easing.quad) }), -1, true);
  }, []);
  const anim = useAnimatedStyle(() => ({ opacity: interpolate(t.value, [0, 1], [0.35, 0.8]) }));
  return <Animated.View style={[{ width, height, borderRadius: height / 2, backgroundColor: colors.line }, anim, style]} />;
}

/** Concentric rings that slowly breathe outwards, like sound spreading through a hall. */
export function BreathingRings({ size, active = true, level = 0 }: { size: number; active?: boolean; level?: number }) {
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      {[0, 1, 2].map((i) => (
        <Ring key={i} size={size} delay={i * 1000} active={active} />
      ))}
      <LevelCore size={size * 0.42} level={level} />
    </View>
  );
}

function Ring({ size, delay, active }: { size: number; delay: number; active: boolean }) {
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
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: size / 2, borderWidth: 1.5, borderColor: colors.accentLight },
        anim,
      ]}
    />
  );
}

/** The center disc, swelling gently with the live input level (0..1). */
function LevelCore({ size, level }: { size: number; level: number }) {
  const s = useSharedValue(1);
  useEffect(() => {
    s.value = withTiming(1 + level * 0.25, { duration: 120 });
  }, [level]);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View
      style={[
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accent, shadowColor: colors.accentLight, shadowOpacity: 0.6, shadowRadius: 24 },
        anim,
      ]}
    />
  );
}

/** dBFS metering (about -60..0) to a 0..1 level. */
export function meterToLevel(db: number | undefined) {
  if (db == null || !isFinite(db)) return 0;
  return Math.min(1, Math.max(0, (db + 50) / 45));
}
