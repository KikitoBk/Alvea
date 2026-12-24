// What the widget knows and does, with nothing of Android in it: tested on any computer.
plugins {
    alias(libs.plugins.kotlin.jvm)
    `java-library`
    `java-test-fixtures`
}

dependencies {
    api(libs.serialization.json)
    testImplementation(libs.junit)
}

java {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
}

tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile>().configureEach {
    compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
}

// The same cases as `atProgress` in packages/model.
tasks.test {
    val cases = projectDir.resolve("../../../packages/model/src/media-cases.json")
    inputs.file(cases)
    systemProperty("alvea.cases", cases.path)
}
