/** @type {import('@bacons/apple-targets/app.plugin').Config} */
module.exports = {
  type: "widget",
  name: "SaffWidget",
  displayName: "Saff",
  icon: "../../assets/icon.png",
  // Home Screen and Lock Screen widgets need iOS 17 (containerBackground).
  // The Control Center control is gated to iOS 18 in Swift.
  deploymentTarget: "17.0",
  colors: {
    $widgetBackground: "#0f1a17",
    $accent: "#2f7d62",
    saffBackground: "#0f1a17",
    saffCream: "#f3ead3",
    saffAccent: "#2f7d62",
  },
};
