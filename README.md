# PetArt backend

This is an archived backend source snapshot. It includes the API routes, MongoDB models, and provider integration code. The project includes the MIT license.

Use `env.example` as the local configuration template. Set `ADMIN_UIDS` to the Firebase UIDs of your operators. Protected routes use a Firebase ID token in the Authorization header. The legacy checkout routes require an administrator. Printify webhook processing requires a configured secret and a valid provider signature.

The image generation endpoint accepts an uploaded image or base64 image data. Gallery saves accept image data URIs. The server no longer retrieves images from URLs supplied by these clients.

Review and update the dependencies, pricing and fulfillment logic, and client integration before any production deployment.
