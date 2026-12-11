// onnxruntime-react-native 1.24.3 casts the bridge to RCTCxxBridge, which React Native 0.88 no longer declares.
// The bridgeless RCTBridgeProxy it gets at runtime still answers `runtime`, so declaring the class is enough.
// From Tilawa's docs/support.md ("Building onnxruntime-react-native 1.24.3"), by Yazin (github.com/yazinsai/tilawa).
#ifdef __OBJC__
#import <React/RCTBridge.h>
@interface RCTCxxBridge : RCTBridge
@property (nonatomic, readonly) void *runtime;
@end
#endif
