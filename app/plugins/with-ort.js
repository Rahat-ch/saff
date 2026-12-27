// Expo config plugin: builds onnxruntime-react-native 1.24.3 with React Native 0.88, on iOS and Android.
// The two iOS fixes come from Tilawa's docs/support.md, "Building onnxruntime-react-native 1.24.3"
// (github.com/yazinsai/tilawa, by Yazin). Drop each once upstream fixes it.
//
// 1. The onnxruntime-c pod archive host (download.onnxruntime.ai) returns 404: use a podspec whose source is
//    Tilawa's mirror of the unmodified 1.24.3 archive, pinned by sha256 (plugins/onnxruntime-c.podspec.json).
// 2. OnnxruntimeModule.mm needs RCTCxxBridge declared: force-include plugins/ort-rn-compat.h into that pod.
//
// Android: the package's unimodule.json makes Expo include its Gradle project but never register its ReactPackage, so
// NativeModules.Onnxruntime would be missing. Add the dependency and the package to the app ourselves. The fixes to its
// own Gradle and Java code (Gradle 9, bridgeless, pinned runtime) are in patches/onnxruntime-react-native+1.24.3.patch.
const { withAppBuildGradle, withDangerousMod, withMainApplication } = require("@expo/config-plugins");
const { mergeContents } = require("@expo/config-plugins/build/utils/generateCode");
const fs = require("fs");
const path = require("path");

function withOrtAndroid(config) {
  config = withAppBuildGradle(config, (config) => {
    config.modResults.contents = mergeContents({
      src: config.modResults.contents,
      tag: "saff-onnxruntime",
      anchor: /^dependencies\s*\{$/m,
      offset: 1,
      comment: "    //",
      newSrc: "    implementation project(':onnxruntime-react-native')",
    }).contents;
    return config;
  });
  // Release builds shrink and rename classes, but libonnxruntimejsi.so looks its Java class up by name.
  config = withDangerousMod(config, [
    "android",
    (config) => {
      const rules = path.join(config.modRequest.platformProjectRoot, "app/proguard-rules.pro");
      const src = fs.readFileSync(rules, "utf8");
      const keep = "-keep class ai.onnxruntime.** { *; }";
      if (!src.includes(keep)) fs.writeFileSync(rules, `${src.trimEnd()}\n\n${keep}\n`);
      return config;
    },
  ]);
  return withMainApplication(config, (config) => {
    config.modResults.contents = mergeContents({
      src: config.modResults.contents,
      tag: "saff-onnxruntime-package",
      anchor: /PackageList\(this\)\.packages\.apply \{/,
      offset: 1,
      comment: "          //",
      newSrc: "          add(ai.onnxruntime.reactnative.OnnxruntimePackage())",
    }).contents;
    return config;
  });
}

module.exports = function withOrt(config) {
  return withDangerousMod(withOrtAndroid(config), [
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
