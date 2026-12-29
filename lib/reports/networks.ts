// Which Vista networks count as YouTube. Kept in a pure module so client and server code can both import it.
export function isYouTube(network: string): boolean {
  return network.trim().toLowerCase() === "youtube";
}
