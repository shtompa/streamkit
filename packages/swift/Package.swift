// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "StreamKit",
    platforms: [
        .iOS(.v15),
        .macOS(.v13),
    ],
    products: [
        .library(
            name: "StreamKit",
            targets: ["StreamKit"]
        ),
    ],
    targets: [
        .target(
            name: "StreamKit",
            dependencies: []
        ),
        .testTarget(
            name: "StreamKitTests",
            dependencies: ["StreamKit"]
        ),
    ]
)
