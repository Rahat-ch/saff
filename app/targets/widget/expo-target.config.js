/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = (config) => ({
  type: "widget",
  name: "SaffWidget",
  displayName: config.name, // "Saff", or "Saff Dev"
  icon: "../../assets/icon.png",
  // Home Screen and Lock Screen widgets need iOS 17 (containerBackground).
  // The Control Center control is gated to iOS 18 in Swift.
  deploymentTarget: "17.0",
  colors: {
    // Mihrab, Saff's default appearance: the widget doesn't follow the in-app choice.
    $widgetBackground: "#0C1D17",
    $accent: "#E9C68D",
    saffBackground: "#0C1D17",
    saffCream: "#FFF9E9",
    saffAccent: "#EACD9C",
    saffButtonText: "#152E23",
  },
});
