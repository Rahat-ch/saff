/** Lets animations and touches run between chunks of analysis. */
export const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
