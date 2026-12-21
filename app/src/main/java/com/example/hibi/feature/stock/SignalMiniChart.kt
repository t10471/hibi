package com.example.hibi.feature.stock

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp

private val BullColor = Color(0xFF10B981)
private val BearColor = Color(0xFFEF4444)
private val BlueColor = Color(0xFF3B82F6)
private val AmberColor = Color(0xFFF59E0B)
private val SlateColor = Color(0xFF94A3B8)
private val GridColor = Color(0xFFF1F5F9)
private val DarkLine = Color(0xFF334155)

private fun DrawScope.drawCandle(
    x: Float,
    openY: Float,
    closeY: Float,
    highY: Float,
    lowY: Float,
    bull: Boolean,
    bodyWidthRatio: Float = 0.11f,
) {
    val w = size.width
    val h = size.height
    val c = if (bull) BullColor else BearColor
    val cx = x * w
    drawLine(
        color = c,
        start = Offset(cx, highY * h),
        end = Offset(cx, lowY * h),
        strokeWidth = 1.6.dp.toPx(),
        cap = StrokeCap.Round,
    )
    val bw = bodyWidthRatio * w
    val top = minOf(openY, closeY) * h
    val bh = maxOf(kotlin.math.abs(closeY - openY) * h, 2.5.dp.toPx())
    drawRoundRect(
        color = c,
        topLeft = Offset(cx - bw / 2f, top),
        size = Size(bw, bh),
        cornerRadius = CornerRadius(1.5.dp.toPx(), 1.5.dp.toPx()),
    )
}

private fun DrawScope.drawPolyline(
    points: List<Pair<Float, Float>>,
    color: Color,
    strokeDp: Float = 2f,
    dashed: Boolean = false,
) {
    if (points.size < 2) return
    val path = Path().apply {
        moveTo(points.first().first * size.width, points.first().second * size.height)
        for (i in 1 until points.size) {
            lineTo(points[i].first * size.width, points[i].second * size.height)
        }
    }
    val effect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(6f, 4f)) else null
    drawPath(
        path = path,
        color = color,
        style = Stroke(width = strokeDp.dp.toPx(), cap = StrokeCap.Round, pathEffect = effect),
    )
}

@Composable
internal fun SignalMiniChart(
    diagramId: String,
    modifier: Modifier = Modifier,
) {
    Surface(
        shape = RoundedCornerShape(6.dp),
        color = Color.White,
        border = BorderStroke(1.dp, Color(0xFFE2E8F0)),
        modifier = modifier.size(width = 88.dp, height = 52.dp),
    ) {
        Canvas(modifier = Modifier.size(width = 88.dp, height = 52.dp)) {
            val w = size.width
            val h = size.height
            listOf(0.28f, 0.52f, 0.76f).forEach { gy ->
                drawLine(GridColor, Offset(w * 0.05f, h * gy), Offset(w * 0.95f, h * gy), strokeWidth = 1f)
            }

            when (diagramId) {
                "gc" -> {
                    drawPolyline(listOf(0.08f to 0.46f, 0.50f to 0.52f, 0.92f to 0.58f), AmberColor, 1.8f)
                    drawPolyline(listOf(0.08f to 0.80f, 0.45f to 0.70f, 0.55f to 0.53f, 0.92f to 0.20f), BullColor, 2.2f)
                    drawCircle(BullColor, radius = 4.5.dp.toPx(), center = Offset(w * 0.55f, h * 0.53f), style = Stroke(1.6.dp.toPx()))
                }
                "dc" -> {
                    drawPolyline(listOf(0.08f to 0.56f, 0.50f to 0.50f, 0.92f to 0.44f), AmberColor, 1.8f)
                    drawPolyline(listOf(0.08f to 0.20f, 0.45f to 0.30f, 0.55f to 0.49f, 0.92f to 0.82f), BearColor, 2.2f)
                    drawCircle(BearColor, radius = 4.5.dp.toPx(), center = Offset(w * 0.55f, h * 0.49f), style = Stroke(1.6.dp.toPx()))
                }
                "perfect_order" -> {
                    drawPolyline(listOf(0.08f to 0.64f, 0.50f to 0.40f, 0.92f to 0.16f), BullColor, 2f)
                    drawPolyline(listOf(0.08f to 0.76f, 0.50f to 0.54f, 0.92f to 0.32f), BlueColor, 1.8f)
                    drawPolyline(listOf(0.08f to 0.88f, 0.50f to 0.70f, 0.92f to 0.48f), AmberColor, 1.8f)
                }
                "akasanpei" -> {
                    drawCandle(0.28f, 0.78f, 0.58f, 0.52f, 0.85f, bull = true)
                    drawCandle(0.50f, 0.64f, 0.40f, 0.34f, 0.70f, bull = true)
                    drawCandle(0.72f, 0.46f, 0.20f, 0.14f, 0.52f, bull = true)
                }
                "kurosanpei" -> {
                    drawCandle(0.28f, 0.20f, 0.42f, 0.14f, 0.48f, bull = false)
                    drawCandle(0.50f, 0.36f, 0.60f, 0.30f, 0.66f, bull = false)
                    drawCandle(0.72f, 0.54f, 0.78f, 0.48f, 0.85f, bull = false)
                }
                "akenomyojo" -> {
                    drawCandle(0.26f, 0.20f, 0.60f, 0.14f, 0.65f, bull = false)
                    drawCandle(0.50f, 0.72f, 0.78f, 0.66f, 0.86f, bull = true, bodyWidthRatio = 0.08f)
                    drawCandle(0.74f, 0.64f, 0.24f, 0.18f, 0.70f, bull = true)
                }
                "yoinomyojo" -> {
                    drawCandle(0.26f, 0.78f, 0.40f, 0.34f, 0.84f, bull = true)
                    drawCandle(0.50f, 0.22f, 0.28f, 0.14f, 0.34f, bull = false, bodyWidthRatio = 0.08f)
                    drawCandle(0.74f, 0.36f, 0.76f, 0.30f, 0.82f, bull = false)
                }
                "sanku" -> {
                    drawCandle(0.20f, 0.14f, 0.26f, 0.10f, 0.28f, bull = false, bodyWidthRatio = 0.09f)
                    drawCandle(0.40f, 0.34f, 0.46f, 0.32f, 0.48f, bull = false, bodyWidthRatio = 0.09f)
                    drawCandle(0.60f, 0.54f, 0.66f, 0.52f, 0.68f, bull = false, bodyWidthRatio = 0.09f)
                    drawCandle(0.80f, 0.74f, 0.86f, 0.72f, 0.90f, bull = false, bodyWidthRatio = 0.09f)
                }
                "tsutsumi" -> {
                    drawCandle(0.36f, 0.42f, 0.64f, 0.36f, 0.68f, bull = false)
                    drawCandle(0.62f, 0.72f, 0.26f, 0.20f, 0.78f, bull = true, bodyWidthRatio = 0.14f)
                }
                "harami" -> {
                    drawCandle(0.36f, 0.20f, 0.76f, 0.14f, 0.82f, bull = false, bodyWidthRatio = 0.14f)
                    drawCandle(0.62f, 0.58f, 0.42f, 0.38f, 0.64f, bull = true, bodyWidthRatio = 0.09f)
                }
                "pinbar" -> {
                    drawCandle(0.30f, 0.32f, 0.22f, 0.18f, 0.84f, bull = true)
                    drawLine(Color(0xFFE2E8F0), Offset(w * 0.50f, h * 0.12f), Offset(w * 0.50f, h * 0.88f), strokeWidth = 1f)
                    drawCandle(0.70f, 0.68f, 0.78f, 0.16f, 0.84f, bull = false)
                }
                "bb_reenter" -> {
                    drawRect(Color(0xFFEFF6FF), topLeft = Offset(w * 0.08f, h * 0.26f), size = Size(w * 0.84f, h * 0.44f))
                    drawPolyline(listOf(0.08f to 0.26f, 0.92f to 0.26f), BlueColor, 1.1f, dashed = true)
                    drawPolyline(listOf(0.08f to 0.70f, 0.92f to 0.70f), BlueColor, 1.5f)
                    drawPolyline(listOf(0.12f to 0.42f, 0.34f to 0.58f, 0.52f to 0.86f, 0.68f to 0.82f, 0.86f to 0.58f), BullColor, 2f)
                    drawCircle(BullColor, radius = 3.dp.toPx(), center = Offset(w * 0.78f, h * 0.70f))
                }
                "bb_overheat" -> {
                    drawRect(Color(0xFFFEF2F2), topLeft = Offset(w * 0.08f, h * 0.34f), size = Size(w * 0.84f, h * 0.42f))
                    drawPolyline(listOf(0.08f to 0.34f, 0.92f to 0.34f), BearColor, 1.5f)
                    drawPolyline(listOf(0.08f to 0.76f, 0.92f to 0.76f), SlateColor, 1.1f, dashed = true)
                    drawPolyline(listOf(0.12f to 0.68f, 0.42f to 0.56f, 0.64f to 0.38f, 0.86f to 0.14f), BearColor, 2f)
                    drawCircle(BearColor, radius = 3.dp.toPx(), center = Offset(w * 0.74f, h * 0.27f))
                }
                "bb_squeeze" -> {
                    drawPolyline(listOf(0.08f to 0.14f, 0.50f to 0.36f, 0.92f to 0.42f), BlueColor, 1.5f)
                    drawPolyline(listOf(0.08f to 0.86f, 0.50f to 0.64f, 0.92f to 0.58f), BlueColor, 1.5f)
                    drawPolyline(listOf(0.10f to 0.50f, 0.28f to 0.32f, 0.44f to 0.62f, 0.62f to 0.44f, 0.78f to 0.54f, 0.90f to 0.50f), DarkLine, 1.5f)
                }
                "macd_cross" -> {
                    drawLine(SlateColor, Offset(w * 0.06f, h * 0.55f), Offset(w * 0.94f, h * 0.55f), strokeWidth = 1f)
                    drawPolyline(listOf(0.10f to 0.74f, 0.50f to 0.64f, 0.90f to 0.34f), AmberColor, 1.5f)
                    drawPolyline(listOf(0.10f to 0.82f, 0.48f to 0.66f, 0.58f to 0.54f, 0.90f to 0.20f), BlueColor, 2f)
                    drawCircle(BullColor, radius = 3.dp.toPx(), center = Offset(w * 0.56f, h * 0.56f))
                }
                "vcp" -> {
                    drawPolyline(
                        listOf(0.08f to 0.20f, 0.24f to 0.64f, 0.38f to 0.26f, 0.50f to 0.52f, 0.64f to 0.30f, 0.74f to 0.42f, 0.84f to 0.32f, 0.94f to 0.16f),
                        BlueColor,
                        1.8f,
                    )
                    listOf(0.16f to 0.26f, 0.30f to 0.22f, 0.44f to 0.18f, 0.58f to 0.14f, 0.72f to 0.10f).forEach { (bx, bh) ->
                        drawRect(SlateColor, topLeft = Offset(w * bx, h * (0.94f - bh)), size = Size(w * 0.06f, h * bh))
                    }
                    drawRect(BullColor, topLeft = Offset(w * 0.86f, h * 0.68f), size = Size(w * 0.06f, h * 0.26f))
                }
                "double_bottom" -> {
                    drawPolyline(listOf(0.10f to 0.42f, 0.90f to 0.42f), AmberColor, 1.2f, dashed = true)
                    drawPolyline(listOf(0.10f to 0.26f, 0.28f to 0.80f, 0.50f to 0.42f, 0.70f to 0.80f, 0.92f to 0.20f), BullColor, 2.1f)
                    drawCircle(BullColor, radius = 2.5.dp.toPx(), center = Offset(w * 0.28f, h * 0.80f))
                    drawCircle(BullColor, radius = 2.5.dp.toPx(), center = Offset(w * 0.70f, h * 0.80f))
                }
                "obv_div" -> {
                    drawPolyline(listOf(0.10f to 0.22f, 0.36f to 0.36f, 0.58f to 0.28f, 0.88f to 0.44f), BearColor, 1.7f)
                    drawLine(Color(0xFFE2E8F0), Offset(w * 0.06f, h * 0.52f), Offset(w * 0.94f, h * 0.52f), strokeWidth = 1f)
                    drawPolyline(listOf(0.10f to 0.86f, 0.36f to 0.72f, 0.58f to 0.78f, 0.88f to 0.60f), BullColor, 1.9f)
                }
                "fibo" -> {
                    drawPolyline(listOf(0.10f to 0.40f, 0.90f to 0.40f), BlueColor, 1f, dashed = true)
                    drawPolyline(listOf(0.10f to 0.54f, 0.90f to 0.54f), AmberColor, 1.2f, dashed = true)
                    drawPolyline(listOf(0.10f to 0.68f, 0.90f to 0.68f), BullColor, 1f, dashed = true)
                    drawPolyline(listOf(0.12f to 0.82f, 0.48f to 0.18f, 0.72f to 0.54f, 0.90f to 0.34f), DarkLine, 1.9f)
                    drawCircle(AmberColor, radius = 3.dp.toPx(), center = Offset(w * 0.72f, h * 0.54f))
                }
            }
        }
    }
}
