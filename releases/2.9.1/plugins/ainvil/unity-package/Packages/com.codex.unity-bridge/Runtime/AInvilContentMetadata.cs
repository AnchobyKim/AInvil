using UnityEngine;

namespace Codex.UnityBridge
{
    // Technical provenance only. This component does not implement gameplay.
    [DisallowMultipleComponent]
    public sealed class AInvilContentMetadata : MonoBehaviour
    {
        public string contentId;
        public string planHash;
        public string sourceGuid;
        public string[] generatedAssetPaths;
    }
}
