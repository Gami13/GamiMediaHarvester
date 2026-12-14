import org.gradle.api.DefaultTask
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.tasks.*

@CacheableTask
abstract class GenerateLocaleCodeEnumTask : DefaultTask() {
    @get:InputDirectory @get:PathSensitive(PathSensitivity.RELATIVE) abstract val resourcesDir: DirectoryProperty
    @get:OutputFile abstract val outputFile: RegularFileProperty

    @TaskAction
    fun action() {
        val codes = (resourcesDir.get().asFile.listFiles { f -> f.isDirectory && f.name.startsWith("values-") }
            ?.map { it.name }.orEmpty() + "values-en-rUS")
            .distinct().sorted()
            .map { it.removePrefix("values-").replace("-r", "-") }
            .joinToString(",\n    ") { """${it.uppercase().replace("-", "_")}("$it")""" }

        outputFile.get().asFile.apply {
            parentFile.mkdirs()
            writeText("package com.gami13.gamimediaharvester.locales\n\nenum class LocaleCode(val code: String) {\n    $codes;\n    companion object\n}\n")
        }
    }
}
