package com.elnino.host.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val CanvasBg = Color(0xFF090B0E)
val SurfaceCard = Color(0xFF11141A)
val SurfaceElevated = Color(0xFF171B22)
val LineHairline = Color(0x14FFFFFF)
val InkPrimary = Color(0xFFE8ECF2)
val InkMuted = Color(0xFF939CAD)
val AccentBlue = Color(0xFF3B82F6)
val StateOk = Color(0xFF10B981)
val StateWarn = Color(0xFFF59E0B)
val StateErr = Color(0xFFEF4444)

private val ElNinoDarkColors = darkColorScheme(
    primary = AccentBlue,
    onPrimary = Color.White,
    background = CanvasBg,
    onBackground = InkPrimary,
    surface = SurfaceCard,
    onSurface = InkPrimary,
    surfaceVariant = SurfaceElevated,
    onSurfaceVariant = InkMuted,
    outline = LineHairline,
    error = StateErr,
    onError = Color.White
)

@Composable
fun ElNinoHostTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = ElNinoDarkColors,
        content = content
    )
}
