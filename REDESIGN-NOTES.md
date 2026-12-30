# SwitchFlow UI refresh

## Included
- Liquid-glass styling for floating controls and authentication surfaces.
- Consistent content width, spacing, typography scale, margins, and corner radii.
- Reduced decorative shadows, borders, gradients, and background effects.
- Replaced the branded startup screen with a responsive shimmer skeleton.
- Added Google and Apple OAuth buttons to login and sign-up.
- Updated the service worker to serve cached static assets immediately and refresh them in the background.

## OAuth setup required
The frontend uses Firebase Authentication popup providers. In Firebase Console:
1. Enable **Google** and **Apple** under Authentication → Sign-in method.
2. Add the deployed domain under Authentication → Settings → Authorized domains.
3. Complete Apple's Service ID, Team ID, Key ID, private key, and return URL configuration in Firebase and Apple Developer settings.

Apple sign-in will not work until the Apple provider is configured. No Firebase project settings or secrets were changed by this UI update.
