export const localReferences =
  process.env.NODE_ENV === "development" && process.argv.includes("--local");
export const visibleShade = {
  verification: localReferences ? "reference" : "verified",
};
export const comparable = {
  ...visibleShade,
  protocol: localReferences ? "sRGB" : "D65-2",
};
