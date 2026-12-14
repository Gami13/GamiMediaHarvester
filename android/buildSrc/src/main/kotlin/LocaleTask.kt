import org.gradle.api.DefaultTask
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.tasks.CacheableTask
import org.gradle.api.tasks.InputDirectory
import org.gradle.api.tasks.OutputFile
import org.gradle.api.tasks.PathSensitive
import org.gradle.api.tasks.PathSensitivity
import org.gradle.api.tasks.TaskAction

@CacheableTask
abstract class GenerateLocaleCodeEnumTask : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val resourcesDir: DirectoryProperty

    @get:OutputFile
    abstract val outputFile: RegularFileProperty

    @TaskAction
    fun action() {
        val targetDir = resourcesDir.get().asFile
        val languages = targetDir.listFiles { file -> file.isDirectory }
            ?.asSequence()
            ?.map { it.name }
            ?.filter { it.startsWith("values-") }
            ?.toMutableList()
            ?: mutableListOf()
        languages.add("values-en-rUS")

        val entries = languages
            .distinct()
            .sorted()
            .map { it.removePrefix("values-").replace("-r", "-") }
            .joinToString(",\n    ") { code ->
                """${code.uppercase().replace("-", "_")}("$code")"""
            }

        val out = outputFile.get().asFile
        out.parentFile.mkdirs()
        out.writeText(
            """
            package com.gami13.gamimediaharvester.locales

            enum class LocaleCode(val code: String) {
                $entries;

                companion object
            }
            """.trimIndent() + "\n"
        )
    }
}
