# Why Saff uses the microphone while the phone is locked

Saff listens to a congregational prayer and shows which surahs and ayahs the imam recited. You tap **Start prayer**, lock the phone and pray, so listening has to continue with the screen off. This is what `FOREGROUND_SERVICE_MICROPHONE` is for.

![Saff on a Samsung phone: Start prayer is tapped, the timer counts, the phone is locked, the timer is still counting after unlocking, and Prayer finished is tapped](foreground-service.gif)

1. The user taps **Start prayer**. Listening never starts by itself.
2. The phone is locked. The screen goes black, and Saff's icon stays in the status bar on the lock screen.
3. The phone is unlocked (this moment is cut from the video). The timer has kept counting.
4. The user taps **Prayer finished**. Listening stops, the ayahs are found on the phone, and the recording is deleted.

Listening also stops by itself after 30 minutes at most.

This recording was made in a quiet room, so no recitation was found. [Download the video](foreground-service.mp4) · [Privacy policy](../privacy-android.md)
