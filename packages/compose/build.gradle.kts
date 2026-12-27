plugins {
    kotlin("multiplatform") version "2.0.21"
    `maven-publish`
}

group = "com.github.shtompa"
version = (findProperty("releaseVersion") as String?)?.takeIf { it.isNotBlank() } ?: "0.7.1"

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
