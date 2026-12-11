// Expo config plugin: builds onnxruntime-react-native 1.24.3 on iOS with React Native 0.88.
// The two iOS fixes come from Tilawa's docs/support.md, "Building onnxruntime-react-native 1.24.3"
// (github.com/yazinsai/tilawa, by Yazin). Drop each once upstream fixes it.
//
// 1. The onnxruntime-c pod archive host (download.onnxruntime.ai) returns 404: use a podspec whose source is
//    Tilawa's mirror of the unmodified 1.24.3 archive, pinned by sha256 (plugins/onnxruntime-c.podspec.json).
// 2. OnnxruntimeModule.mm needs RCTCxxBridge declared: force-include plugins/ort-rn-compat.h into that pod.
const { withDangerousMod } = require("@expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");
const fs = require("fs");
const path = require("path");

module.exports = function withOrt(config) {
  return withDangerousMod(config, [
    "ios",
    (config) => {
      const podfile = path.join(config.modRequest.platformProjectRoot, "Podfile");
      let src = fs.readFileSync(podfile, "utf8");
      src = mergeContents({
        src,
        tag: "saff-onnxruntime-c",
        anchor: /^target.+do$/,
        offset: 1,
        comment: "  #",
        newSrc: [
          "  pod 'onnxruntime-c', :podspec => '../plugins/onnxruntime-c.podspec.json'",
          "  pod 'onnxruntime-react-native', :path => '../node_modules/onnxruntime-react-native'",
        ].join("\n"),
      }).contents;
      src = mergeContents({
        src,
        tag: "saff-ort-rn-compat",
        anchor: /^\s*post_install do \|installer\|$/,
        offset: 1,
        comment: "    #",
        newSrc: [
          "    installer.pods_project.targets.select { |t| t.name == 'onnxruntime-react-native' }.each do |t|",
          "      t.build_configurations.each do |c|",
          "        c.build_settings['OTHER_CFLAGS'] = \"$(inherited) -include #{File.expand_path('../plugins/ort-rn-compat.h', __dir__)}\"",
          "      end",
          "    end",
        ].join("\n"),
      }).contents;
      fs.writeFileSync(podfile, src);
      return config;
    },
  ]);
};
