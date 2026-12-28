import { requireNativeModule } from "expo";

const native = requireNativeModule<{ nextTick(): Promise<void> }>("SaffRecorder");

/** Lets animations and touches run between chunks of analysis. Not setTimeout: it never fires with the screen locked. */
export const yieldToUi = () => native.nextTick();
