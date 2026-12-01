const { withAppBuildGradle, withProjectBuildGradle } = require('@expo/config-plugins');

/**
 * Ensures Windows React Native New Architecture CMake/Ninja builds keep object file
 * paths safely below the 260-character Windows MAX_PATH limit across :app and all subprojects.
 */
module.exports = function withWindowsCmakeFix(config) {
  config = withAppBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;

    if (!contents.includes('CMAKE_OBJECT_PATH_MAX=')) {
      contents = contents.replace(
        /(buildConfigField\s+"String",\s+"REACT_NATIVE_RELEASE_LEVEL",[^\r\n]+)/,
        `$1

        externalNativeBuild {
            cmake {
                // Keep object dir + 32-char MD5 hashed object filenames safely under 260 chars on Windows
                arguments "-DCMAKE_OBJECT_PATH_MAX=240"
            }
        }`,
      );
    }

    if (!contents.includes('buildStagingDirectory file')) {
      contents = contents.replace(
        /(defaultConfig\s*\{[\s\S]*?\n    \})/,
        `$1
    if (org.gradle.internal.os.OperatingSystem.current().isWindows()) {
        externalNativeBuild {
            cmake {
                buildStagingDirectory file("\${rootDir.toPath().root}dgcxx")
            }
        }
    }`,
      );
    }

    mod.modResults.contents = contents;
    return mod;
  });

  config = withProjectBuildGradle(config, (mod) => {
    let contents = mod.modResults.contents;

    if (!contents.includes('CMAKE_OBJECT_PATH_MAX=200')) {
      contents = `${contents.trimEnd()}

subprojects { sub ->
  if (org.gradle.internal.os.OperatingSystem.current().isWindows() && sub.name != 'app') {
    def applyCmakeFix = {
      def androidComponentsExt = sub.extensions.findByName('androidComponents')
      if (androidComponentsExt != null) {
        androidComponentsExt.finalizeDsl { ext ->
          if (ext.externalNativeBuild?.cmake?.path != null) {
            ext.externalNativeBuild.cmake.buildStagingDirectory = file("\${rootDir.toPath().root}dgcxx/\${sub.name}")
            ext.defaultConfig.externalNativeBuild.cmake.arguments.add('-DCMAKE_OBJECT_PATH_MAX=200')
          }
        }
      }
    }
    sub.plugins.withId('com.android.application') { applyCmakeFix() }
    sub.plugins.withId('com.android.library') { applyCmakeFix() }
  }
}
`;
    }

    mod.modResults.contents = contents;
    return mod;
  });

  return config;
};
