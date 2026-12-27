plugins {
    kotlin("multiplatform") version "2.0.21"
    `maven-publish`
}

group = "com.shtompa.streamkit"
version = (findProperty("releaseVersion") as String?)?.takeIf { it.isNotBlank() } ?: "0.7.0"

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

publishing {
    repositories {
        maven {
            name = "GitHubPackages"
            url = uri("https://maven.pkg.github.com/shtompa/streamkit")
            credentials {
                username = (findProperty("gpr.user") as String?) ?: System.getenv("GITHUB_ACTOR")
                password = (findProperty("gpr.key") as String?) ?: System.getenv("GITHUB_TOKEN")
            }
        }
    }
}
