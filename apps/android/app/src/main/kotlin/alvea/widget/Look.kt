package alvea.widget

/** The two themes of the app (apps/web/src/styles.css), in what a widget can draw. */
class Look(
    val ink: Int,
    val soft: Int,
    val accent: Int,
    val onButton: Int,
    val onChip: Int,
    val panel: Int,
    val button: Int,
    val pill: Int,
    val chip: Int,
    val chipOn: Int,
    val round: Int,
    val foot: Int,
    val noCover: Int,
) {
    companion object {
        private val AMBRE = Look(
            ink = 0xFFF7ECDF.toInt(), soft = 0xFFC6B19B.toInt(), accent = 0xFFFFC978.toInt(), onButton = 0xFF2B1605.toInt(), onChip = 0xFFFFE7C2.toInt(),
            panel = R.drawable.panel_ambre, button = R.drawable.button_ambre, pill = R.drawable.pill_ambre, chip = R.drawable.chip_ambre, chipOn = R.drawable.chip_on_ambre,
            round = R.drawable.round_ambre, foot = R.drawable.foot_ambre, noCover = R.drawable.cover_ambre,
        )
        private val MIEL = Look(
            ink = 0xFF1C0F05.toInt(), soft = 0xFF4F3217.toInt(), accent = 0xFF1C0F05.toInt(), onButton = 0xFFFFC94A.toInt(), onChip = 0xFFFFC94A.toInt(),
            panel = R.drawable.panel_miel, button = R.drawable.button_miel, pill = R.drawable.pill_miel, chip = R.drawable.chip_miel, chipOn = R.drawable.chip_on_miel,
            round = R.drawable.round_miel, foot = R.drawable.foot_miel, noCover = R.drawable.cover_miel,
        )

        fun of(theme: String) = if (theme == "miel") MIEL else AMBRE
    }
}
