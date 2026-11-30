import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot } from 'firebase/firestore';
import { db } from '../firebase';
import { WorkoutVideoBrief } from '../types';

/**
 * Real-time subscription to Firestore `workout_channel_briefs` populated by local YouTube sync.
 */
export function useWorkoutVideoBriefs() {
  const [briefs, setBriefs] = useState<WorkoutVideoBrief[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, 'workout_channel_briefs'),
      (snapshot) => {
        const items: WorkoutVideoBrief[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            videoId: String(d.videoId || docSnap.id),
            channelId: String(d.channelId || ''),
            channelName: String(d.channelName || ''),
            channelHandle: d.channelHandle ? String(d.channelHandle) : undefined,
            title: String(d.title || ''),
            url: String(d.url || `https://www.youtube.com/watch?v=${docSnap.id}`),
            published: String(d.published || ''),
            category: d.category ? String(d.category) : undefined,
            summary: String(d.summary || ''),
            keyTakeaways: Array.isArray(d.keyTakeaways) ? d.keyTakeaways.map(String) : [],
            targetMusclesOrTopics: Array.isArray(d.targetMusclesOrTopics)
              ? d.targetMusclesOrTopics.map(String)
              : [],
            cautions: Array.isArray(d.cautions) ? d.cautions.map(String) : [],
            updatedAt: d.updatedAt ? String(d.updatedAt) : undefined,
          };
        });
        items.sort((a, b) =>
          (b.published || b.updatedAt || '').localeCompare(a.published || a.updatedAt || '')
        );
        setBriefs(items);
        setLoading(false);
      },
      (err) => {
        console.error('Failed to listen workout_channel_briefs:', err);
        setLoading(false);
      }
    );
    return () => unsubscribe();
  }, []);

  const deleteBrief = async (videoId: string) => {
    await deleteDoc(doc(db, 'workout_channel_briefs', videoId));
  };

  return { briefs, loading, deleteBrief };
}
