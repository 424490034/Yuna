/**
 * fileIconsData — 文件树图标字模数据（Seti 字体映射表；由 theme-seti 图标定义转换生成，勿手工编辑）。
 * char 为字体码位，color 为图标主题定义的标准色（亮暗主题共用）。
 */

export interface SetiIconDef {
	/** 字体码位（如 \uE001） */
	char: string;
	/** 图标标准色（未定义时回退主题前景色） */
	color?: string;
}

/** 图标定义表：def 名 → 字模码位与颜色 */
export const SETI_ICON_DEFS: Record<string, SetiIconDef> = {
	"_R_light": {
		"char": "\\E001",
		"color": "#498ba7"
	},
	"_R": {
		"char": "\\E001",
		"color": "#519aba"
	},
	"_argdown_light": {
		"char": "\\E003",
		"color": "#498ba7"
	},
	"_argdown": {
		"char": "\\E003",
		"color": "#519aba"
	},
	"_asm_light": {
		"char": "\\E004",
		"color": "#b8383d"
	},
	"_asm": {
		"char": "\\E004",
		"color": "#cc3e44"
	},
	"_audio_light": {
		"char": "\\E005",
		"color": "#9068b0"
	},
	"_audio": {
		"char": "\\E005",
		"color": "#a074c4"
	},
	"_babel_light": {
		"char": "\\E006",
		"color": "#b7b73b"
	},
	"_babel": {
		"char": "\\E006",
		"color": "#cbcb41"
	},
	"_bazel_light": {
		"char": "\\E007",
		"color": "#7fae42"
	},
	"_bazel": {
		"char": "\\E007",
		"color": "#8dc149"
	},
	"_bazel_1_light": {
		"char": "\\E007",
		"color": "#455155"
	},
	"_bazel_1": {
		"char": "\\E007",
		"color": "#4d5a5e"
	},
	"_bicep_light": {
		"char": "\\E008",
		"color": "#498ba7"
	},
	"_bicep": {
		"char": "\\E008",
		"color": "#519aba"
	},
	"_bower_light": {
		"char": "\\E009",
		"color": "#cc6d2e"
	},
	"_bower": {
		"char": "\\E009",
		"color": "#e37933"
	},
	"_bsl_light": {
		"char": "\\E00A",
		"color": "#b8383d"
	},
	"_bsl": {
		"char": "\\E00A",
		"color": "#cc3e44"
	},
	"_c_light": {
		"char": "\\E00C",
		"color": "#498ba7"
	},
	"_c": {
		"char": "\\E00C",
		"color": "#519aba"
	},
	"_c-sharp_light": {
		"char": "\\E00B",
		"color": "#498ba7"
	},
	"_c-sharp": {
		"char": "\\E00B",
		"color": "#519aba"
	},
	"_c_1_light": {
		"char": "\\E00C",
		"color": "#9068b0"
	},
	"_c_1": {
		"char": "\\E00C",
		"color": "#a074c4"
	},
	"_c_2_light": {
		"char": "\\E00C",
		"color": "#b7b73b"
	},
	"_c_2": {
		"char": "\\E00C",
		"color": "#cbcb41"
	},
	"_cake_light": {
		"char": "\\E00D",
		"color": "#b8383d"
	},
	"_cake": {
		"char": "\\E00D",
		"color": "#cc3e44"
	},
	"_cake_php_light": {
		"char": "\\E00E",
		"color": "#b8383d"
	},
	"_cake_php": {
		"char": "\\E00E",
		"color": "#cc3e44"
	},
	"_clock_light": {
		"char": "\\E012",
		"color": "#498ba7"
	},
	"_clock": {
		"char": "\\E012",
		"color": "#519aba"
	},
	"_clock_1_light": {
		"char": "\\E012",
		"color": "#627379"
	},
	"_clock_1": {
		"char": "\\E012",
		"color": "#6d8086"
	},
	"_clojure_light": {
		"char": "\\E013",
		"color": "#7fae42"
	},
	"_clojure": {
		"char": "\\E013",
		"color": "#8dc149"
	},
	"_clojure_1_light": {
		"char": "\\E013",
		"color": "#498ba7"
	},
	"_clojure_1": {
		"char": "\\E013",
		"color": "#519aba"
	},
	"_code-climate_light": {
		"char": "\\E014",
		"color": "#7fae42"
	},
	"_code-climate": {
		"char": "\\E014",
		"color": "#8dc149"
	},
	"_code-search_light": {
		"char": "\\E015",
		"color": "#9068b0"
	},
	"_code-search": {
		"char": "\\E015",
		"color": "#a074c4"
	},
	"_coffee_light": {
		"char": "\\E016",
		"color": "#b7b73b"
	},
	"_coffee": {
		"char": "\\E016",
		"color": "#cbcb41"
	},
	"_coldfusion_light": {
		"char": "\\E018",
		"color": "#498ba7"
	},
	"_coldfusion": {
		"char": "\\E018",
		"color": "#519aba"
	},
	"_config_light": {
		"char": "\\E019",
		"color": "#627379"
	},
	"_config": {
		"char": "\\E019",
		"color": "#6d8086"
	},
	"_cpp_light": {
		"char": "\\E01A",
		"color": "#498ba7"
	},
	"_cpp": {
		"char": "\\E01A",
		"color": "#519aba"
	},
	"_cpp_1_light": {
		"char": "\\E01A",
		"color": "#9068b0"
	},
	"_cpp_1": {
		"char": "\\E01A",
		"color": "#a074c4"
	},
	"_cpp_2_light": {
		"char": "\\E01A",
		"color": "#b7b73b"
	},
	"_cpp_2": {
		"char": "\\E01A",
		"color": "#cbcb41"
	},
	"_crystal_light": {
		"char": "\\E01B",
		"color": "#bfc2c1"
	},
	"_crystal": {
		"char": "\\E01B",
		"color": "#d4d7d6"
	},
	"_crystal_embedded_light": {
		"char": "\\E01C",
		"color": "#bfc2c1"
	},
	"_crystal_embedded": {
		"char": "\\E01C",
		"color": "#d4d7d6"
	},
	"_css_light": {
		"char": "\\E01D",
		"color": "#498ba7"
	},
	"_css": {
		"char": "\\E01D",
		"color": "#519aba"
	},
	"_csv_light": {
		"char": "\\E01E",
		"color": "#7fae42"
	},
	"_csv": {
		"char": "\\E01E",
		"color": "#8dc149"
	},
	"_cu_light": {
		"char": "\\E01F",
		"color": "#7fae42"
	},
	"_cu": {
		"char": "\\E01F",
		"color": "#8dc149"
	},
	"_cu_1_light": {
		"char": "\\E01F",
		"color": "#9068b0"
	},
	"_cu_1": {
		"char": "\\E01F",
		"color": "#a074c4"
	},
	"_d_light": {
		"char": "\\E020",
		"color": "#b8383d"
	},
	"_d": {
		"char": "\\E020",
		"color": "#cc3e44"
	},
	"_dart_light": {
		"char": "\\E021",
		"color": "#498ba7"
	},
	"_dart": {
		"char": "\\E021",
		"color": "#519aba"
	},
	"_db_light": {
		"char": "\\E022",
		"color": "#dd4b78"
	},
	"_db": {
		"char": "\\E022",
		"color": "#f55385"
	},
	"_db_1_light": {
		"char": "\\E022",
		"color": "#498ba7"
	},
	"_db_1": {
		"char": "\\E022",
		"color": "#519aba"
	},
	"_default_light": {
		"char": "\\E023",
		"color": "#bfc2c1"
	},
	"_default": {
		"char": "\\E023",
		"color": "#d4d7d6"
	},
	"_docker_light": {
		"char": "\\E025",
		"color": "#498ba7"
	},
	"_docker": {
		"char": "\\E025",
		"color": "#519aba"
	},
	"_docker_1_light": {
		"char": "\\E025",
		"color": "#455155"
	},
	"_docker_1": {
		"char": "\\E025",
		"color": "#4d5a5e"
	},
	"_docker_2_light": {
		"char": "\\E025",
		"color": "#7fae42"
	},
	"_docker_2": {
		"char": "\\E025",
		"color": "#8dc149"
	},
	"_docker_3_light": {
		"char": "\\E025",
		"color": "#dd4b78"
	},
	"_docker_3": {
		"char": "\\E025",
		"color": "#f55385"
	},
	"_ejs_light": {
		"char": "\\E027",
		"color": "#b7b73b"
	},
	"_ejs": {
		"char": "\\E027",
		"color": "#cbcb41"
	},
	"_elixir_light": {
		"char": "\\E028",
		"color": "#9068b0"
	},
	"_elixir": {
		"char": "\\E028",
		"color": "#a074c4"
	},
	"_elixir_script_light": {
		"char": "\\E029",
		"color": "#9068b0"
	},
	"_elixir_script": {
		"char": "\\E029",
		"color": "#a074c4"
	},
	"_elm_light": {
		"char": "\\E02A",
		"color": "#498ba7"
	},
	"_elm": {
		"char": "\\E02A",
		"color": "#519aba"
	},
	"_eslint_light": {
		"char": "\\E02C",
		"color": "#9068b0"
	},
	"_eslint": {
		"char": "\\E02C",
		"color": "#a074c4"
	},
	"_eslint_1_light": {
		"char": "\\E02C",
		"color": "#455155"
	},
	"_eslint_1": {
		"char": "\\E02C",
		"color": "#4d5a5e"
	},
	"_ethereum_light": {
		"char": "\\E02D",
		"color": "#498ba7"
	},
	"_ethereum": {
		"char": "\\E02D",
		"color": "#519aba"
	},
	"_f-sharp_light": {
		"char": "\\E02E",
		"color": "#498ba7"
	},
	"_f-sharp": {
		"char": "\\E02E",
		"color": "#519aba"
	},
	"_favicon_light": {
		"char": "\\E02F",
		"color": "#b7b73b"
	},
	"_favicon": {
		"char": "\\E02F",
		"color": "#cbcb41"
	},
	"_firebase_light": {
		"char": "\\E030",
		"color": "#cc6d2e"
	},
	"_firebase": {
		"char": "\\E030",
		"color": "#e37933"
	},
	"_firefox_light": {
		"char": "\\E031",
		"color": "#cc6d2e"
	},
	"_firefox": {
		"char": "\\E031",
		"color": "#e37933"
	},
	"_font_light": {
		"char": "\\E033",
		"color": "#b8383d"
	},
	"_font": {
		"char": "\\E033",
		"color": "#cc3e44"
	},
	"_git_light": {
		"char": "\\E034",
		"color": "#3b4b52"
	},
	"_git": {
		"char": "\\E034",
		"color": "#41535b"
	},
	"_github_light": {
		"char": "\\E037",
		"color": "#bfc2c1"
	},
	"_github": {
		"char": "\\E037",
		"color": "#d4d7d6"
	},
	"_gitlab_light": {
		"char": "\\E038",
		"color": "#cc6d2e"
	},
	"_gitlab": {
		"char": "\\E038",
		"color": "#e37933"
	},
	"_go_light": {
		"char": "\\E039",
		"color": "#498ba7"
	},
	"_go": {
		"char": "\\E039",
		"color": "#519aba"
	},
	"_go2_light": {
		"char": "\\E03A",
		"color": "#498ba7"
	},
	"_go2": {
		"char": "\\E03A",
		"color": "#519aba"
	},
	"_godot_light": {
		"char": "\\E03B",
		"color": "#498ba7"
	},
	"_godot": {
		"char": "\\E03B",
		"color": "#519aba"
	},
	"_godot_1_light": {
		"char": "\\E03B",
		"color": "#b8383d"
	},
	"_godot_1": {
		"char": "\\E03B",
		"color": "#cc3e44"
	},
	"_godot_2_light": {
		"char": "\\E03B",
		"color": "#b7b73b"
	},
	"_godot_2": {
		"char": "\\E03B",
		"color": "#cbcb41"
	},
	"_godot_3_light": {
		"char": "\\E03B",
		"color": "#9068b0"
	},
	"_godot_3": {
		"char": "\\E03B",
		"color": "#a074c4"
	},
	"_gradle_light": {
		"char": "\\E03C",
		"color": "#498ba7"
	},
	"_gradle": {
		"char": "\\E03C",
		"color": "#519aba"
	},
	"_grails_light": {
		"char": "\\E03D",
		"color": "#7fae42"
	},
	"_grails": {
		"char": "\\E03D",
		"color": "#8dc149"
	},
	"_graphql_light": {
		"char": "\\E03E",
		"color": "#dd4b78"
	},
	"_graphql": {
		"char": "\\E03E",
		"color": "#f55385"
	},
	"_grunt_light": {
		"char": "\\E03F",
		"color": "#cc6d2e"
	},
	"_grunt": {
		"char": "\\E03F",
		"color": "#e37933"
	},
	"_gulp_light": {
		"char": "\\E040",
		"color": "#b8383d"
	},
	"_gulp": {
		"char": "\\E040",
		"color": "#cc3e44"
	},
	"_hacklang_light": {
		"char": "\\E041",
		"color": "#cc6d2e"
	},
	"_hacklang": {
		"char": "\\E041",
		"color": "#e37933"
	},
	"_haml_light": {
		"char": "\\E042",
		"color": "#b8383d"
	},
	"_haml": {
		"char": "\\E042",
		"color": "#cc3e44"
	},
	"_happenings_light": {
		"char": "\\E043",
		"color": "#498ba7"
	},
	"_happenings": {
		"char": "\\E043",
		"color": "#519aba"
	},
	"_haskell_light": {
		"char": "\\E044",
		"color": "#9068b0"
	},
	"_haskell": {
		"char": "\\E044",
		"color": "#a074c4"
	},
	"_haxe_light": {
		"char": "\\E045",
		"color": "#cc6d2e"
	},
	"_haxe": {
		"char": "\\E045",
		"color": "#e37933"
	},
	"_haxe_1_light": {
		"char": "\\E045",
		"color": "#b7b73b"
	},
	"_haxe_1": {
		"char": "\\E045",
		"color": "#cbcb41"
	},
	"_haxe_2_light": {
		"char": "\\E045",
		"color": "#498ba7"
	},
	"_haxe_2": {
		"char": "\\E045",
		"color": "#519aba"
	},
	"_haxe_3_light": {
		"char": "\\E045",
		"color": "#9068b0"
	},
	"_haxe_3": {
		"char": "\\E045",
		"color": "#a074c4"
	},
	"_heroku_light": {
		"char": "\\E046",
		"color": "#9068b0"
	},
	"_heroku": {
		"char": "\\E046",
		"color": "#a074c4"
	},
	"_hex_light": {
		"char": "\\E047",
		"color": "#b8383d"
	},
	"_hex": {
		"char": "\\E047",
		"color": "#cc3e44"
	},
	"_html_light": {
		"char": "\\E048",
		"color": "#498ba7"
	},
	"_html": {
		"char": "\\E048",
		"color": "#519aba"
	},
	"_html_1_light": {
		"char": "\\E048",
		"color": "#7fae42"
	},
	"_html_1": {
		"char": "\\E048",
		"color": "#8dc149"
	},
	"_html_2_light": {
		"char": "\\E048",
		"color": "#b7b73b"
	},
	"_html_2": {
		"char": "\\E048",
		"color": "#cbcb41"
	},
	"_html_3_light": {
		"char": "\\E048",
		"color": "#cc6d2e"
	},
	"_html_3": {
		"char": "\\E048",
		"color": "#e37933"
	},
	"_html_erb_light": {
		"char": "\\E049",
		"color": "#b8383d"
	},
	"_html_erb": {
		"char": "\\E049",
		"color": "#cc3e44"
	},
	"_ignored_light": {
		"char": "\\E04A",
		"color": "#3b4b52"
	},
	"_ignored": {
		"char": "\\E04A",
		"color": "#41535b"
	},
	"_illustrator_light": {
		"char": "\\E04B",
		"color": "#b7b73b"
	},
	"_illustrator": {
		"char": "\\E04B",
		"color": "#cbcb41"
	},
	"_image_light": {
		"char": "\\E04C",
		"color": "#9068b0"
	},
	"_image": {
		"char": "\\E04C",
		"color": "#a074c4"
	},
	"_info_light": {
		"char": "\\E04D",
		"color": "#498ba7"
	},
	"_info": {
		"char": "\\E04D",
		"color": "#519aba"
	},
	"_ionic_light": {
		"char": "\\E04E",
		"color": "#498ba7"
	},
	"_ionic": {
		"char": "\\E04E",
		"color": "#519aba"
	},
	"_jade_light": {
		"char": "\\E04F",
		"color": "#b8383d"
	},
	"_jade": {
		"char": "\\E04F",
		"color": "#cc3e44"
	},
	"_java_light": {
		"char": "\\E050",
		"color": "#b8383d"
	},
	"_java": {
		"char": "\\E050",
		"color": "#cc3e44"
	},
	"_java_1_light": {
		"char": "\\E050",
		"color": "#498ba7"
	},
	"_java_1": {
		"char": "\\E050",
		"color": "#519aba"
	},
	"_javascript_light": {
		"char": "\\E051",
		"color": "#b7b73b"
	},
	"_javascript": {
		"char": "\\E051",
		"color": "#cbcb41"
	},
	"_javascript_1_light": {
		"char": "\\E051",
		"color": "#cc6d2e"
	},
	"_javascript_1": {
		"char": "\\E051",
		"color": "#e37933"
	},
	"_javascript_2_light": {
		"char": "\\E051",
		"color": "#498ba7"
	},
	"_javascript_2": {
		"char": "\\E051",
		"color": "#519aba"
	},
	"_jenkins_light": {
		"char": "\\E052",
		"color": "#b8383d"
	},
	"_jenkins": {
		"char": "\\E052",
		"color": "#cc3e44"
	},
	"_jinja_light": {
		"char": "\\E053",
		"color": "#b8383d"
	},
	"_jinja": {
		"char": "\\E053",
		"color": "#cc3e44"
	},
	"_json_light": {
		"char": "\\E055",
		"color": "#b7b73b"
	},
	"_json": {
		"char": "\\E055",
		"color": "#cbcb41"
	},
	"_json_1_light": {
		"char": "\\E055",
		"color": "#7fae42"
	},
	"_json_1": {
		"char": "\\E055",
		"color": "#8dc149"
	},
	"_julia_light": {
		"char": "\\E056",
		"color": "#9068b0"
	},
	"_julia": {
		"char": "\\E056",
		"color": "#a074c4"
	},
	"_karma_light": {
		"char": "\\E057",
		"color": "#7fae42"
	},
	"_karma": {
		"char": "\\E057",
		"color": "#8dc149"
	},
	"_kotlin_light": {
		"char": "\\E058",
		"color": "#cc6d2e"
	},
	"_kotlin": {
		"char": "\\E058",
		"color": "#e37933"
	},
	"_less_light": {
		"char": "\\E059",
		"color": "#498ba7"
	},
	"_less": {
		"char": "\\E059",
		"color": "#519aba"
	},
	"_license_light": {
		"char": "\\E05A",
		"color": "#b7b73b"
	},
	"_license": {
		"char": "\\E05A",
		"color": "#cbcb41"
	},
	"_license_1_light": {
		"char": "\\E05A",
		"color": "#cc6d2e"
	},
	"_license_1": {
		"char": "\\E05A",
		"color": "#e37933"
	},
	"_license_2_light": {
		"char": "\\E05A",
		"color": "#b8383d"
	},
	"_license_2": {
		"char": "\\E05A",
		"color": "#cc3e44"
	},
	"_liquid_light": {
		"char": "\\E05B",
		"color": "#7fae42"
	},
	"_liquid": {
		"char": "\\E05B",
		"color": "#8dc149"
	},
	"_livescript_light": {
		"char": "\\E05C",
		"color": "#498ba7"
	},
	"_livescript": {
		"char": "\\E05C",
		"color": "#519aba"
	},
	"_lock_light": {
		"char": "\\E05D",
		"color": "#7fae42"
	},
	"_lock": {
		"char": "\\E05D",
		"color": "#8dc149"
	},
	"_lua_light": {
		"char": "\\E05E",
		"color": "#498ba7"
	},
	"_lua": {
		"char": "\\E05E",
		"color": "#519aba"
	},
	"_makefile_light": {
		"char": "\\E05F",
		"color": "#cc6d2e"
	},
	"_makefile": {
		"char": "\\E05F",
		"color": "#e37933"
	},
	"_makefile_1_light": {
		"char": "\\E05F",
		"color": "#9068b0"
	},
	"_makefile_1": {
		"char": "\\E05F",
		"color": "#a074c4"
	},
	"_makefile_2_light": {
		"char": "\\E05F",
		"color": "#627379"
	},
	"_makefile_2": {
		"char": "\\E05F",
		"color": "#6d8086"
	},
	"_makefile_3_light": {
		"char": "\\E05F",
		"color": "#498ba7"
	},
	"_makefile_3": {
		"char": "\\E05F",
		"color": "#519aba"
	},
	"_markdown_light": {
		"char": "\\E060",
		"color": "#498ba7"
	},
	"_markdown": {
		"char": "\\E060",
		"color": "#519aba"
	},
	"_maven_light": {
		"char": "\\E061",
		"color": "#b8383d"
	},
	"_maven": {
		"char": "\\E061",
		"color": "#cc3e44"
	},
	"_mdo_light": {
		"char": "\\E062",
		"color": "#b8383d"
	},
	"_mdo": {
		"char": "\\E062",
		"color": "#cc3e44"
	},
	"_mustache_light": {
		"char": "\\E063",
		"color": "#cc6d2e"
	},
	"_mustache": {
		"char": "\\E063",
		"color": "#e37933"
	},
	"_nim_light": {
		"char": "\\E065",
		"color": "#b7b73b"
	},
	"_nim": {
		"char": "\\E065",
		"color": "#cbcb41"
	},
	"_notebook_light": {
		"char": "\\E066",
		"color": "#498ba7"
	},
	"_notebook": {
		"char": "\\E066",
		"color": "#519aba"
	},
	"_npm_light": {
		"char": "\\E067",
		"color": "#3b4b52"
	},
	"_npm": {
		"char": "\\E067",
		"color": "#41535b"
	},
	"_npm_1_light": {
		"char": "\\E067",
		"color": "#b8383d"
	},
	"_npm_1": {
		"char": "\\E067",
		"color": "#cc3e44"
	},
	"_npm_ignored_light": {
		"char": "\\E068",
		"color": "#3b4b52"
	},
	"_npm_ignored": {
		"char": "\\E068",
		"color": "#41535b"
	},
	"_nunjucks_light": {
		"char": "\\E069",
		"color": "#7fae42"
	},
	"_nunjucks": {
		"char": "\\E069",
		"color": "#8dc149"
	},
	"_ocaml_light": {
		"char": "\\E06A",
		"color": "#cc6d2e"
	},
	"_ocaml": {
		"char": "\\E06A",
		"color": "#e37933"
	},
	"_odata_light": {
		"char": "\\E06B",
		"color": "#cc6d2e"
	},
	"_odata": {
		"char": "\\E06B",
		"color": "#e37933"
	},
	"_pddl_light": {
		"char": "\\E06C",
		"color": "#9068b0"
	},
	"_pddl": {
		"char": "\\E06C",
		"color": "#a074c4"
	},
	"_pdf_light": {
		"char": "\\E06D",
		"color": "#b8383d"
	},
	"_pdf": {
		"char": "\\E06D",
		"color": "#cc3e44"
	},
	"_perl_light": {
		"char": "\\E06E",
		"color": "#498ba7"
	},
	"_perl": {
		"char": "\\E06E",
		"color": "#519aba"
	},
	"_photoshop_light": {
		"char": "\\E06F",
		"color": "#498ba7"
	},
	"_photoshop": {
		"char": "\\E06F",
		"color": "#519aba"
	},
	"_php_light": {
		"char": "\\E070",
		"color": "#9068b0"
	},
	"_php": {
		"char": "\\E070",
		"color": "#a074c4"
	},
	"_pipeline_light": {
		"char": "\\E071",
		"color": "#cc6d2e"
	},
	"_pipeline": {
		"char": "\\E071",
		"color": "#e37933"
	},
	"_plan_light": {
		"char": "\\E072",
		"color": "#7fae42"
	},
	"_plan": {
		"char": "\\E072",
		"color": "#8dc149"
	},
	"_platformio_light": {
		"char": "\\E073",
		"color": "#cc6d2e"
	},
	"_platformio": {
		"char": "\\E073",
		"color": "#e37933"
	},
	"_powershell_light": {
		"char": "\\E074",
		"color": "#498ba7"
	},
	"_powershell": {
		"char": "\\E074",
		"color": "#519aba"
	},
	"_prisma_light": {
		"char": "\\E075",
		"color": "#498ba7"
	},
	"_prisma": {
		"char": "\\E075",
		"color": "#519aba"
	},
	"_prolog_light": {
		"char": "\\E077",
		"color": "#cc6d2e"
	},
	"_prolog": {
		"char": "\\E077",
		"color": "#e37933"
	},
	"_pug_light": {
		"char": "\\E078",
		"color": "#b8383d"
	},
	"_pug": {
		"char": "\\E078",
		"color": "#cc3e44"
	},
	"_puppet_light": {
		"char": "\\E079",
		"color": "#b7b73b"
	},
	"_puppet": {
		"char": "\\E079",
		"color": "#cbcb41"
	},
	"_purescript_light": {
		"char": "\\E07A",
		"color": "#bfc2c1"
	},
	"_purescript": {
		"char": "\\E07A",
		"color": "#d4d7d6"
	},
	"_python_light": {
		"char": "\\E07B",
		"color": "#498ba7"
	},
	"_python": {
		"char": "\\E07B",
		"color": "#519aba"
	},
	"_react_light": {
		"char": "\\E07D",
		"color": "#498ba7"
	},
	"_react": {
		"char": "\\E07D",
		"color": "#519aba"
	},
	"_react_1_light": {
		"char": "\\E07D",
		"color": "#cc6d2e"
	},
	"_react_1": {
		"char": "\\E07D",
		"color": "#e37933"
	},
	"_reasonml_light": {
		"char": "\\E07E",
		"color": "#b8383d"
	},
	"_reasonml": {
		"char": "\\E07E",
		"color": "#cc3e44"
	},
	"_rescript_light": {
		"char": "\\E07F",
		"color": "#b8383d"
	},
	"_rescript": {
		"char": "\\E07F",
		"color": "#cc3e44"
	},
	"_rescript_1_light": {
		"char": "\\E07F",
		"color": "#dd4b78"
	},
	"_rescript_1": {
		"char": "\\E07F",
		"color": "#f55385"
	},
	"_rollup_light": {
		"char": "\\E080",
		"color": "#b8383d"
	},
	"_rollup": {
		"char": "\\E080",
		"color": "#cc3e44"
	},
	"_ruby_light": {
		"char": "\\E081",
		"color": "#b8383d"
	},
	"_ruby": {
		"char": "\\E081",
		"color": "#cc3e44"
	},
	"_rust_light": {
		"char": "\\E082",
		"color": "#627379"
	},
	"_rust": {
		"char": "\\E082",
		"color": "#6d8086"
	},
	"_salesforce_light": {
		"char": "\\E083",
		"color": "#498ba7"
	},
	"_salesforce": {
		"char": "\\E083",
		"color": "#519aba"
	},
	"_sass_light": {
		"char": "\\E084",
		"color": "#dd4b78"
	},
	"_sass": {
		"char": "\\E084",
		"color": "#f55385"
	},
	"_sbt_light": {
		"char": "\\E085",
		"color": "#498ba7"
	},
	"_sbt": {
		"char": "\\E085",
		"color": "#519aba"
	},
	"_scala_light": {
		"char": "\\E086",
		"color": "#b8383d"
	},
	"_scala": {
		"char": "\\E086",
		"color": "#cc3e44"
	},
	"_shell_light": {
		"char": "\\E089",
		"color": "#7fae42"
	},
	"_shell": {
		"char": "\\E089",
		"color": "#8dc149"
	},
	"_slim_light": {
		"char": "\\E08A",
		"color": "#cc6d2e"
	},
	"_slim": {
		"char": "\\E08A",
		"color": "#e37933"
	},
	"_smarty_light": {
		"char": "\\E08B",
		"color": "#b7b73b"
	},
	"_smarty": {
		"char": "\\E08B",
		"color": "#cbcb41"
	},
	"_spring_light": {
		"char": "\\E08C",
		"color": "#7fae42"
	},
	"_spring": {
		"char": "\\E08C",
		"color": "#8dc149"
	},
	"_stylelint_light": {
		"char": "\\E08D",
		"color": "#bfc2c1"
	},
	"_stylelint": {
		"char": "\\E08D",
		"color": "#d4d7d6"
	},
	"_stylelint_1_light": {
		"char": "\\E08D",
		"color": "#455155"
	},
	"_stylelint_1": {
		"char": "\\E08D",
		"color": "#4d5a5e"
	},
	"_stylus_light": {
		"char": "\\E08E",
		"color": "#7fae42"
	},
	"_stylus": {
		"char": "\\E08E",
		"color": "#8dc149"
	},
	"_sublime_light": {
		"char": "\\E08F",
		"color": "#cc6d2e"
	},
	"_sublime": {
		"char": "\\E08F",
		"color": "#e37933"
	},
	"_svelte_light": {
		"char": "\\E090",
		"color": "#b8383d"
	},
	"_svelte": {
		"char": "\\E090",
		"color": "#cc3e44"
	},
	"_svg_light": {
		"char": "\\E091",
		"color": "#9068b0"
	},
	"_svg": {
		"char": "\\E091",
		"color": "#a074c4"
	},
	"_svg_1_light": {
		"char": "\\E091",
		"color": "#498ba7"
	},
	"_svg_1": {
		"char": "\\E091",
		"color": "#519aba"
	},
	"_swift_light": {
		"char": "\\E092",
		"color": "#cc6d2e"
	},
	"_swift": {
		"char": "\\E092",
		"color": "#e37933"
	},
	"_terraform_light": {
		"char": "\\E093",
		"color": "#9068b0"
	},
	"_terraform": {
		"char": "\\E093",
		"color": "#a074c4"
	},
	"_tex_light": {
		"char": "\\E094",
		"color": "#498ba7"
	},
	"_tex": {
		"char": "\\E094",
		"color": "#519aba"
	},
	"_tex_1_light": {
		"char": "\\E094",
		"color": "#b7b73b"
	},
	"_tex_1": {
		"char": "\\E094",
		"color": "#cbcb41"
	},
	"_tex_2_light": {
		"char": "\\E094",
		"color": "#cc6d2e"
	},
	"_tex_2": {
		"char": "\\E094",
		"color": "#e37933"
	},
	"_tex_3_light": {
		"char": "\\E094",
		"color": "#bfc2c1"
	},
	"_tex_3": {
		"char": "\\E094",
		"color": "#d4d7d6"
	},
	"_todo": {
		"char": "\\E096"
	},
	"_tsconfig_light": {
		"char": "\\E097",
		"color": "#498ba7"
	},
	"_tsconfig": {
		"char": "\\E097",
		"color": "#519aba"
	},
	"_twig_light": {
		"char": "\\E098",
		"color": "#7fae42"
	},
	"_twig": {
		"char": "\\E098",
		"color": "#8dc149"
	},
	"_typescript_light": {
		"char": "\\E099",
		"color": "#498ba7"
	},
	"_typescript": {
		"char": "\\E099",
		"color": "#519aba"
	},
	"_typescript_1_light": {
		"char": "\\E099",
		"color": "#cc6d2e"
	},
	"_typescript_1": {
		"char": "\\E099",
		"color": "#e37933"
	},
	"_vala_light": {
		"char": "\\E09A",
		"color": "#627379"
	},
	"_vala": {
		"char": "\\E09A",
		"color": "#6d8086"
	},
	"_video_light": {
		"char": "\\E09B",
		"color": "#dd4b78"
	},
	"_video": {
		"char": "\\E09B",
		"color": "#f55385"
	},
	"_vite_light": {
		"char": "\\E09C",
		"color": "#b7b73b"
	},
	"_vite": {
		"char": "\\E09C",
		"color": "#cbcb41"
	},
	"_vue_light": {
		"char": "\\E09D",
		"color": "#7fae42"
	},
	"_vue": {
		"char": "\\E09D",
		"color": "#8dc149"
	},
	"_wasm_light": {
		"char": "\\E09E",
		"color": "#9068b0"
	},
	"_wasm": {
		"char": "\\E09E",
		"color": "#a074c4"
	},
	"_wat_light": {
		"char": "\\E09F",
		"color": "#9068b0"
	},
	"_wat": {
		"char": "\\E09F",
		"color": "#a074c4"
	},
	"_webpack_light": {
		"char": "\\E0A0",
		"color": "#498ba7"
	},
	"_webpack": {
		"char": "\\E0A0",
		"color": "#519aba"
	},
	"_wgt_light": {
		"char": "\\E0A1",
		"color": "#498ba7"
	},
	"_wgt": {
		"char": "\\E0A1",
		"color": "#519aba"
	},
	"_windows_light": {
		"char": "\\E0A2",
		"color": "#498ba7"
	},
	"_windows": {
		"char": "\\E0A2",
		"color": "#519aba"
	},
	"_word_light": {
		"char": "\\E0A3",
		"color": "#498ba7"
	},
	"_word": {
		"char": "\\E0A3",
		"color": "#519aba"
	},
	"_xls_light": {
		"char": "\\E0A4",
		"color": "#7fae42"
	},
	"_xls": {
		"char": "\\E0A4",
		"color": "#8dc149"
	},
	"_xml_light": {
		"char": "\\E0A5",
		"color": "#cc6d2e"
	},
	"_xml": {
		"char": "\\E0A5",
		"color": "#e37933"
	},
	"_yarn_light": {
		"char": "\\E0A6",
		"color": "#498ba7"
	},
	"_yarn": {
		"char": "\\E0A6",
		"color": "#519aba"
	},
	"_yml_light": {
		"char": "\\E0A7",
		"color": "#9068b0"
	},
	"_yml": {
		"char": "\\E0A7",
		"color": "#a074c4"
	},
	"_zig_light": {
		"char": "\\E0A8",
		"color": "#cc6d2e"
	},
	"_zig": {
		"char": "\\E0A8",
		"color": "#e37933"
	},
	"_zip_light": {
		"char": "\\E0A9",
		"color": "#b8383d"
	},
	"_zip": {
		"char": "\\E0A9",
		"color": "#cc3e44"
	},
	"_zip_1_light": {
		"char": "\\E0A9",
		"color": "#627379"
	},
	"_zip_1": {
		"char": "\\E0A9",
		"color": "#6d8086"
	}
};

/** 扩展名 → def 名映射 */
export const SETI_FILE_EXT: Record<string, string> = {
	"bsl": "_bsl",
	"mdo": "_mdo",
	"cls": "_salesforce",
	"apex": "_salesforce",
	"asm": "_asm",
	"s": "_asm",
	"bicep": "_bicep",
	"bzl": "_bazel",
	"bazel": "_bazel",
	"build": "_bazel",
	"workspace": "_bazel",
	"bazelignore": "_bazel",
	"bazelversion": "_bazel",
	"h": "_c_1",
	"aspx": "_html",
	"ascx": "_html_1",
	"asax": "_html_2",
	"master": "_html_2",
	"hh": "_cpp_1",
	"hpp": "_cpp_1",
	"hxx": "_cpp_1",
	"h++": "_cpp_1",
	"edn": "_clojure_1",
	"cfc": "_coldfusion",
	"cfm": "_coldfusion",
	"litcoffee": "_coffee",
	"config": "_config",
	"cr": "_crystal",
	"ecr": "_crystal_embedded",
	"slang": "_crystal_embedded",
	"cson": "_json",
	"css.map": "_css",
	"sss": "_css",
	"csv": "_csv",
	"xls": "_xls",
	"xlsx": "_xls",
	"cuh": "_cu_1",
	"hu": "_cu_1",
	"cake": "_cake",
	"ctp": "_cake_php",
	"d": "_d",
	"doc": "_word",
	"docx": "_word",
	"ejs": "_ejs",
	"ex": "_elixir",
	"exs": "_elixir_script",
	"elm": "_elm",
	"ico": "_favicon",
	"gitconfig": "_git",
	"gitkeep": "_git",
	"gitattributes": "_git",
	"gitmodules": "_git",
	"slide": "_go",
	"article": "_go",
	"gd": "_godot",
	"godot": "_godot_1",
	"tres": "_godot_2",
	"tscn": "_godot_3",
	"gradle": "_gradle",
	"gsp": "_grails",
	"gql": "_graphql",
	"graphql": "_graphql",
	"graphqls": "_graphql",
	"hack": "_hacklang",
	"haml": "_haml",
	"hs": "_haskell",
	"lhs": "_haskell",
	"hx": "_haxe",
	"hxs": "_haxe_1",
	"hxp": "_haxe_2",
	"hxml": "_haxe_3",
	"jade": "_jade",
	"class": "_java_1",
	"classpath": "_java",
	"js.map": "_javascript",
	"cjs.map": "_javascript",
	"mjs.map": "_javascript",
	"spec.js": "_javascript_1",
	"spec.cjs": "_javascript_1",
	"spec.mjs": "_javascript_1",
	"test.js": "_javascript_1",
	"test.cjs": "_javascript_1",
	"test.mjs": "_javascript_1",
	"es": "_javascript",
	"es5": "_javascript",
	"es7": "_javascript",
	"jinja": "_jinja",
	"jinja2": "_jinja",
	"kt": "_kotlin",
	"kts": "_kotlin",
	"liquid": "_liquid",
	"ls": "_livescript",
	"argdown": "_argdown",
	"ad": "_argdown",
	"mustache": "_mustache",
	"stache": "_mustache",
	"nim": "_nim",
	"nims": "_nim",
	"github-issues": "_github",
	"ipynb": "_notebook",
	"njk": "_nunjucks",
	"nunjucks": "_nunjucks",
	"nunjs": "_nunjucks",
	"nunj": "_nunjucks",
	"njs": "_nunjucks",
	"nj": "_nunjucks",
	"npm-debug.log": "_npm",
	"npmignore": "_npm_1",
	"npmrc": "_npm_1",
	"ml": "_ocaml",
	"mli": "_ocaml",
	"cmx": "_ocaml",
	"cmxa": "_ocaml",
	"odata": "_odata",
	"php.inc": "_php",
	"pipeline": "_pipeline",
	"pddl": "_pddl",
	"plan": "_plan",
	"happenings": "_happenings",
	"prisma": "_prisma",
	"pp": "_puppet",
	"epp": "_puppet",
	"purs": "_purescript",
	"spec.jsx": "_react_1",
	"test.jsx": "_react_1",
	"cjsx": "_react",
	"spec.tsx": "_react_1",
	"test.tsx": "_react_1",
	"re": "_reasonml",
	"res": "_rescript",
	"resi": "_rescript_1",
	"r": "_R",
	"rmd": "_R",
	"erb": "_html_erb",
	"erb.html": "_html_erb",
	"html.erb": "_html_erb",
	"sass": "_sass",
	"springbeans": "_spring",
	"slim": "_slim",
	"smarty.tpl": "_smarty",
	"tpl": "_smarty",
	"sbt": "_sbt",
	"scala": "_scala",
	"sol": "_ethereum",
	"styl": "_stylus",
	"svelte": "_svelte",
	"soql": "_db_1",
	"tf": "_terraform",
	"tf.json": "_terraform",
	"tfvars": "_terraform",
	"tfvars.json": "_terraform",
	"dtx": "_tex_2",
	"ins": "_tex_3",
	"toml": "_config",
	"twig": "_twig",
	"spec.ts": "_typescript_1",
	"test.ts": "_typescript_1",
	"vala": "_vala",
	"vapi": "_vala",
	"component": "_html_3",
	"vue": "_vue",
	"wasm": "_wasm",
	"wat": "_wat",
	"pro": "_prolog",
	"zig": "_zig",
	"jar": "_zip",
	"zip": "_zip_1",
	"wgt": "_wgt",
	"ai": "_illustrator",
	"psd": "_photoshop",
	"pdf": "_pdf",
	"eot": "_font",
	"ttf": "_font",
	"woff": "_font",
	"woff2": "_font",
	"otf": "_font",
	"avif": "_image",
	"gif": "_image",
	"jpg": "_image",
	"jpeg": "_image",
	"png": "_image",
	"pxm": "_image",
	"svg": "_svg",
	"svgx": "_image",
	"tiff": "_image",
	"webp": "_image",
	"sublime-project": "_sublime",
	"sublime-workspace": "_sublime",
	"mov": "_video",
	"ogv": "_video",
	"webm": "_video",
	"avi": "_video",
	"mpg": "_video",
	"mp4": "_video",
	"mp3": "_audio",
	"ogg": "_audio",
	"wav": "_audio",
	"flac": "_audio",
	"3ds": "_svg_1",
	"3dm": "_svg_1",
	"stl": "_svg_1",
	"obj": "_svg_1",
	"dae": "_svg_1",
	"babelrc": "_babel",
	"babelrc.js": "_babel",
	"babelrc.cjs": "_babel",
	"bazelrc": "_bazel_1",
	"bowerrc": "_bower",
	"dockerignore": "_docker_1",
	"codeclimate.yml": "_code-climate",
	"eslintrc": "_eslint",
	"eslintrc.js": "_eslint",
	"eslintrc.cjs": "_eslint",
	"eslintrc.yaml": "_eslint",
	"eslintrc.yml": "_eslint",
	"eslintrc.json": "_eslint",
	"eslintignore": "_eslint_1",
	"firebaserc": "_firebase",
	"gitlab-ci.yml": "_gitlab",
	"jshintrc": "_javascript_2",
	"jscsrc": "_javascript_2",
	"stylelintrc": "_stylelint",
	"stylelintrc.json": "_stylelint",
	"stylelintrc.yaml": "_stylelint",
	"stylelintrc.yml": "_stylelint",
	"stylelintrc.js": "_stylelint",
	"stylelintignore": "_stylelint_1",
	"direnv": "_config",
	"static": "_config",
	"slugignore": "_config",
	"tmp": "_clock_1",
	"htaccess": "_config",
	"key": "_lock",
	"cert": "_lock",
	"cer": "_lock",
	"crt": "_lock",
	"pem": "_lock",
	"ds_store": "_ignored"
};

/** 精确文件名 → def 名映射 */
export const SETI_FILE_NAMES: Record<string, string> = {
	"mix": "_hex",
	"karma.conf.js": "_karma",
	"karma.conf.cjs": "_karma",
	"karma.conf.mjs": "_karma",
	"karma.conf.coffee": "_karma",
	"readme.md": "_info",
	"readme.txt": "_info",
	"readme": "_info",
	"changelog.md": "_clock",
	"changelog.txt": "_clock",
	"changelog": "_clock",
	"changes.md": "_clock",
	"changes.txt": "_clock",
	"changes": "_clock",
	"version.md": "_clock",
	"version.txt": "_clock",
	"version": "_clock",
	"mvnw": "_maven",
	"pom.xml": "_maven",
	"tsconfig.json": "_tsconfig",
	"vite.config.js": "_vite",
	"vite.config.ts": "_vite",
	"vite.config.mjs": "_vite",
	"vite.config.mts": "_vite",
	"vite.config.cjs": "_vite",
	"vite.config.cts": "_vite",
	"swagger.json": "_json_1",
	"swagger.yml": "_json_1",
	"swagger.yaml": "_json_1",
	"mime.types": "_config",
	"jenkinsfile": "_jenkins",
	"babel.config.js": "_babel",
	"babel.config.json": "_babel",
	"babel.config.cjs": "_babel",
	"build": "_bazel",
	"build.bazel": "_bazel",
	"workspace": "_bazel",
	"workspace.bazel": "_bazel",
	"bower.json": "_bower",
	"docker-healthcheck": "_docker_2",
	"eslint.config.js": "_eslint",
	"firebase.json": "_firebase",
	"geckodriver": "_firefox",
	"gruntfile.js": "_grunt",
	"gruntfile.babel.js": "_grunt",
	"gruntfile.coffee": "_grunt",
	"gulpfile": "_gulp",
	"gulpfile.js": "_gulp",
	"ionic.config.json": "_ionic",
	"ionic.project": "_ionic",
	"platformio.ini": "_platformio",
	"rollup.config.js": "_rollup",
	"sass-lint.yml": "_sass",
	"stylelint.config.js": "_stylelint",
	"stylelint.config.cjs": "_stylelint",
	"stylelint.config.mjs": "_stylelint",
	"yarn.clean": "_yarn",
	"yarn.lock": "_yarn",
	"webpack.config.js": "_webpack",
	"webpack.config.cjs": "_webpack",
	"webpack.config.mjs": "_webpack",
	"webpack.config.ts": "_webpack",
	"webpack.config.build.js": "_webpack",
	"webpack.config.build.cjs": "_webpack",
	"webpack.config.build.mjs": "_webpack",
	"webpack.config.build.ts": "_webpack",
	"webpack.common.js": "_webpack",
	"webpack.common.cjs": "_webpack",
	"webpack.common.mjs": "_webpack",
	"webpack.common.ts": "_webpack",
	"webpack.dev.js": "_webpack",
	"webpack.dev.cjs": "_webpack",
	"webpack.dev.mjs": "_webpack",
	"webpack.dev.ts": "_webpack",
	"webpack.prod.js": "_webpack",
	"webpack.prod.cjs": "_webpack",
	"webpack.prod.mjs": "_webpack",
	"webpack.prod.ts": "_webpack",
	"license": "_license",
	"licence": "_license",
	"license.txt": "_license",
	"licence.txt": "_license",
	"license.md": "_license",
	"licence.md": "_license",
	"copying": "_license",
	"copying.txt": "_license",
	"copying.md": "_license",
	"compiling": "_license_1",
	"compiling.txt": "_license_1",
	"compiling.md": "_license_1",
	"contributing": "_license_2",
	"contributing.txt": "_license_2",
	"contributing.md": "_license_2",
	"qmakefile": "_makefile_1",
	"omakefile": "_makefile_2",
	"cmakelists.txt": "_makefile_3",
	"procfile": "_heroku",
	"todo": "_todo",
	"todo.txt": "_todo",
	"todo.md": "_todo",
	"npm-debug.log": "_npm_ignored"
};

/** 语言 ID → def 名映射 */
export const SETI_LANGUAGE_IDS: Record<string, string> = {
	"bat": "_windows",
	"clojure": "_clojure",
	"coffeescript": "_coffee",
	"jsonc": "_json",
	"json": "_json",
	"c": "_c",
	"cpp": "_cpp",
	"cuda-cpp": "_cu",
	"csharp": "_c-sharp",
	"css": "_css",
	"dart": "_dart",
	"dockerfile": "_docker",
	"dotenv": "_config",
	"ignore": "_git",
	"fsharp": "_f-sharp",
	"git-commit": "_git",
	"go": "_go2",
	"groovy": "_grails",
	"handlebars": "_mustache",
	"html": "_html_3",
	"properties": "_config",
	"java": "_java",
	"javascriptreact": "_react",
	"javascript": "_javascript",
	"julia": "_julia",
	"tex": "_tex_1",
	"latex": "_tex",
	"less": "_less",
	"lua": "_lua",
	"makefile": "_makefile",
	"markdown": "_markdown",
	"objective-c": "_c_2",
	"objective-cpp": "_cpp_2",
	"perl": "_perl",
	"php": "_php",
	"powershell": "_powershell",
	"jade": "_pug",
	"python": "_python",
	"r": "_R",
	"razor": "_html",
	"ruby": "_ruby",
	"rust": "_rust",
	"scss": "_sass",
	"search-result": "_code-search",
	"shellscript": "_shell",
	"sql": "_db",
	"swift": "_swift",
	"typescript": "_typescript",
	"typescriptreact": "_react",
	"xml": "_xml",
	"dockercompose": "_docker_3",
	"yaml": "_yml",
	"argdown": "_argdown",
	"bicep": "_bicep",
	"elixir": "_elixir",
	"elm": "_elm",
	"erb": "_html_erb",
	"github-issues": "_github",
	"gradle": "_gradle",
	"godot": "_godot",
	"haml": "_haml",
	"haskell": "_haskell",
	"haxe": "_haxe",
	"jinja": "_jinja",
	"kotlin": "_kotlin",
	"mustache": "_mustache",
	"nunjucks": "_nunjucks",
	"ocaml": "_ocaml",
	"rescript": "_rescript",
	"sass": "_sass",
	"stylus": "_stylus",
	"terraform": "_terraform",
	"todo": "_todo",
	"vala": "_vala",
	"vue": "_vue",
	"jsonl": "_json",
	"postcss": "_css",
	"django-html": "_html_3",
	"blade": "_php",
	"prompt": "_markdown",
	"instructions": "_markdown",
	"chatagent": "_markdown",
	"skill": "_markdown"
};

/** 默认文件图标 def 名 */
export const SETI_DEFAULT_DEF = "_default";
