package com.example.hibi.notify

import android.util.Log
import com.example.hibi.data.AuthManager
import com.google.firebase.firestore.SetOptions
import com.google.firebase.Firebase
import com.google.firebase.firestore.firestore
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class HibiFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d("FCM", "New FCM token generated: $token")
        registerTokenToFirestore(token)
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        Log.d("FCM", "Message received from: ${remoteMessage.from}")

        val targetTab = remoteMessage.data["nav_tab"]
        val title = remoteMessage.notification?.title
            ?: remoteMessage.data["title"]
            ?: if (targetTab == NAV_TAB_WORKOUT) "💪 筋トレYouTube更新" else "株の買い時リマインダー"

        val body = remoteMessage.notification?.body
            ?: remoteMessage.data["body"]
            ?: if (targetTab == NAV_TAB_WORKOUT) "新しい筋トレ解説動画の要約が届きました" else "設定されたシナリオの買い場時期になりました"

        val notificationId = System.currentTimeMillis().toInt()
        if (targetTab == NAV_TAB_WORKOUT) {
            postWorkoutNotification(
                context = applicationContext,
                notificationId = notificationId,
                title = title,
                body = body,
            )
        } else {
            postStockNotification(
                context = applicationContext,
                notificationId = notificationId,
                title = title,
                body = body,
            )
        }
    }

    companion object {
        /**
         * アプリ起動時などに呼び出して、最新の FCM トークンを Firestore に同期する
         */
        fun syncDeviceToken() {
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    Log.d("FCM", "Current FCM token: $token")
                    registerTokenToFirestore(token)
                }
                .addOnFailureListener { e ->
                    Log.w("FCM", "Fetching FCM registration token failed", e)
                }
        }

        private fun registerTokenToFirestore(token: String) {
            if (!AuthManager.isOwnerSignedIn()) {
                Log.d("FCM", "Skipping token sync until owner signs in.")
                return
            }
            val data = mapOf(
                "token" to token,
                "updatedAt" to com.google.firebase.Timestamp.now(),
            )
            Firebase.firestore.collection("fcm_tokens").document(token)
                .set(data, SetOptions.merge())
                .addOnSuccessListener {
                    Log.d("FCM", "Device token registered to Firestore successfully")
                }
                .addOnFailureListener { e ->
                    Log.w("FCM", "Failed to register device token to Firestore", e)
                }
        }
    }
}
