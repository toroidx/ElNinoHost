package com.elnino.host.core

import android.content.Context
import com.elnino.host.model.CertStatus
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.asn1.x509.Extension
import org.bouncycastle.asn1.x509.GeneralName
import org.bouncycastle.asn1.x509.GeneralNames
import org.bouncycastle.asn1.x509.KeyUsage
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.openssl.jcajce.JcaPEMWriter
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.io.FileInputStream
import java.io.FileWriter
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.util.Date

class TlsCertGenerator(private val context: Context) {

    private val certDir: File get() = File(context.filesDir, "certs").apply { mkdirs() }
    val certFile: File get() = File(certDir, "cert.pem")
    val keyFile: File get() = File(certDir, "key.pem")

    fun status(): CertStatus {
        if (!certFile.exists() || !keyFile.exists()) {
            return CertStatus(false, certFile.absolutePath, keyFile.absolutePath, emptyList(), null, null)
        }
        return try {
            val cf = CertificateFactory.getInstance("X.509")
            val cert = FileInputStream(certFile).use { cf.generateCertificate(it) as X509Certificate }
            val sans = cert.subjectAlternativeNames?.mapNotNull { entry ->
                val value = entry.getOrNull(1)?.toString()
                val type = entry.getOrNull(0) as? Int
                when (type) { 2 -> "DNS:$value"; 7 -> "IP:$value"; else -> value }
            } ?: emptyList()
            val fp = MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString(":") { "%02X".format(it) }
            CertStatus(true, certFile.absolutePath, keyFile.absolutePath, sans, cert.notAfter.time, fp)
        } catch (_: Exception) {
            CertStatus(false, certFile.absolutePath, keyFile.absolutePath, emptyList(), null, null)
        }
    }

    fun needsRegenerationForIp(hotspotIp: String?): Boolean {
        val current = status()
        if (!current.exists) return true
        if (current.expiresAtMs != null && current.expiresAtMs < System.currentTimeMillis() + 86_400_000L) return true
        if (!hotspotIp.isNullOrBlank() && hotspotIp != "127.0.0.1") {
            return !current.sanList.contains("IP:$hotspotIp")
        }
        return false
    }

    fun generate(hotspotIp: String?): CertStatus {
        val kpg = KeyPairGenerator.getInstance("EC", BouncyCastleProvider.PROVIDER_NAME)
        kpg.initialize(ECGenParameterSpec("secp256r1"), SecureRandom())
        val keyPair = kpg.generateKeyPair()

        val now = System.currentTimeMillis()
        val notBefore = Date(now - 24L * 60 * 60 * 1000)
        val notAfter = Date(now + 365L * 2 * 24 * 60 * 60 * 1000)
        val subject = X500Name("CN=manuals.playstation.net, O=ElNino Host Local")
        val builder = JcaX509v3CertificateBuilder(subject, BigInteger(128, SecureRandom()).abs(), notBefore, notAfter, subject, keyPair.public)

        val names = mutableListOf(
            GeneralName(GeneralName.dNSName, "manuals.playstation.net"),
            GeneralName(GeneralName.dNSName, "localhost"),
            GeneralName(GeneralName.iPAddress, "127.0.0.1")
        )
        if (!hotspotIp.isNullOrBlank() && hotspotIp != "127.0.0.1") {
            names.add(GeneralName(GeneralName.iPAddress, hotspotIp))
        }
        builder.addExtension(Extension.subjectAlternativeName, false, GeneralNames(names.toTypedArray()))
        builder.addExtension(Extension.basicConstraints, true, BasicConstraints(true))
        builder.addExtension(Extension.keyUsage, true, KeyUsage(KeyUsage.digitalSignature or KeyUsage.keyCertSign))

        val signer = JcaContentSignerBuilder("SHA256withECDSA").setProvider(BouncyCastleProvider.PROVIDER_NAME).build(keyPair.private)
        val cert = JcaX509CertificateConverter().setProvider(BouncyCastleProvider.PROVIDER_NAME).getCertificate(builder.build(signer))

        JcaPEMWriter(FileWriter(certFile)).use { it.writeObject(cert) }
        JcaPEMWriter(FileWriter(keyFile)).use { it.writeObject(keyPair.private) }
        return status()
    }
}
