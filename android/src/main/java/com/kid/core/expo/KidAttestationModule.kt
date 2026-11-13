package com.kid.core.expo

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.GeneralSecurityException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.ProviderException
import java.security.spec.ECGenParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private const val KEYSTORE = "AndroidKeyStore"
private const val ATTESTATION_ALIAS = "com.k-id.core.attestation"

// Key Attestation as the Android SDK does it: a throwaway Keystore key per mint, since the challenge is bound when the
// key is made.
class KidAttestationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("KidAttestation")

    AsyncFunction("keyAttestationChain") Coroutine { challenge: String ->
      withContext(Dispatchers.IO) { attestationChain(Base64.decode(challenge, Base64.NO_WRAP)) }
    }
  }

  private fun attestationChain(challenge: ByteArray): List<String>? = try {
    val generator = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, KEYSTORE)
    generator.initialize(
      KeyGenParameterSpec.Builder(ATTESTATION_ALIAS, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .setAttestationChallenge(challenge)
        .build(),
    )
    generator.generateKeyPair()
    val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    val chain = keyStore.getCertificateChain(ATTESTATION_ALIAS)?.map { Base64.encodeToString(it.encoded, Base64.NO_WRAP) }
    keyStore.deleteEntry(ATTESTATION_ALIAS)
    chain
  } catch (_: GeneralSecurityException) {
    null
  } catch (_: ProviderException) {
    null
  }
}
