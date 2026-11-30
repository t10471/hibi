package com.example.hibi.data

import android.util.Log
import com.google.firebase.Firebase
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.firestore

/**
 * Firestore listener and mutations for `workout_channel_briefs` populated by local YouTube sync.
 */
class WorkoutBriefsDataSource {

    fun observeBriefs(onUpdate: (List<WorkoutVideoBrief>) -> Unit): ListenerRegistration =
        Firebase.firestore.collection("workout_channel_briefs")
            .addSnapshotListener { snapshot, error ->
                if (error != null) {
                    Log.w(TAG, "Workout briefs listen failed.", error)
                    return@addSnapshotListener
                }
                if (snapshot != null) {
                    val list = snapshot.documents.mapNotNull { doc ->
                        runCatching {
                            val d = doc.data ?: return@mapNotNull null
                            WorkoutVideoBrief(
                                videoId = (d["videoId"] as? String)?.ifBlank { doc.id } ?: doc.id,
                                channelId = d["channelId"] as? String ?: "",
                                channelName = d["channelName"] as? String ?: "",
                                channelHandle = d["channelHandle"] as? String ?: "",
                                title = d["title"] as? String ?: "",
                                url = d["url"] as? String ?: "https://www.youtube.com/watch?v=${doc.id}",
                                published = d["published"] as? String ?: "",
                                category = d["category"] as? String ?: "筋トレ",
                                summary = d["summary"] as? String ?: "",
                                keyTakeaways = (d["keyTakeaways"] as? List<*>)?.filterIsInstance<String>().orEmpty(),
                                targetMusclesOrTopics = (d["targetMusclesOrTopics"] as? List<*>)
                                    ?.filterIsInstance<String>()
                                    .orEmpty(),
                                cautions = (d["cautions"] as? List<*>)?.filterIsInstance<String>().orEmpty(),
                                updatedAt = d["updatedAt"] as? String ?: "",
                            )
                        }.getOrNull()
                    }.sortedByDescending { it.published.ifBlank { it.updatedAt } }
                    onUpdate(list)
                }
            }

    fun deleteBrief(videoId: String) {
        Firebase.firestore.collection("workout_channel_briefs").document(videoId)
            .delete()
            .addOnFailureListener { e -> Log.w(TAG, "Failed to delete workout brief $videoId", e) }
    }

    private companion object {
        const val TAG = "WorkoutBriefsSource"
    }
}
