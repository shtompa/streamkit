plugins {
    kotlin("multiplatform") version "2.0.21"
    `maven-publish`
}

group = "com.shtompa.streamkit"
version = "0.5.0"

repositories {
    mavenCentral()
}

kotlin {
    jvm()
    // Uncomment targets as needed for your build:
    // iosArm64()
    // iosSimulatorArm64()

    sourceSets {
        commonMain.dependencies {
            // Zero runtime dependencies
        }
        commonTest.dependencies {
            implementation(kotlin("test"))
        }
    }
}
